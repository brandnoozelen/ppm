-- Task type "Meilenstein" (feedback 2026-11-27, Sprint 11d): follows the rules of a task – optionally
-- under an epic, may hold subtasks (src/lib/ticket-hierarchy.ts). The new enum value is only used at
-- run time inside the function below, so adding it in the same transaction is fine.
ALTER TYPE "ticket_type" ADD VALUE IF NOT EXISTS 'milestone';
--> statement-breakpoint

CREATE OR REPLACE FUNCTION enforce_ticket_hierarchy() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent_type ticket_type;
BEGIN
  IF NEW."parent_id" IS NOT NULL THEN
    -- FOR SHARE: a concurrent type change of the parent waits for us (and then sees this child).
    SELECT "type" INTO parent_type FROM "ticket"
      WHERE "id" = NEW."parent_id" AND "project_id" = NEW."project_id" AND "workspace_id" = NEW."workspace_id"
      FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ticket_hierarchy:invalid_parent' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  IF NEW."type" = 'epic' AND NEW."parent_id" IS NOT NULL THEN
    RAISE EXCEPTION 'ticket_hierarchy:epic_no_parent' USING ERRCODE = 'check_violation';
  ELSIF NEW."type" = 'subtask' AND NEW."parent_id" IS NULL THEN
    RAISE EXCEPTION 'ticket_hierarchy:subtask_needs_parent' USING ERRCODE = 'check_violation';
  ELSIF NEW."type" = 'subtask' AND parent_type::text NOT IN ('story', 'task', 'milestone') THEN
    RAISE EXCEPTION 'ticket_hierarchy:parent_must_be_story_or_task' USING ERRCODE = 'check_violation';
  ELSIF NEW."type"::text IN ('story', 'task', 'milestone') AND NEW."parent_id" IS NOT NULL AND parent_type <> 'epic' THEN
    RAISE EXCEPTION 'ticket_hierarchy:parent_must_be_epic' USING ERRCODE = 'check_violation';
  END IF;

  -- A type change must keep every child valid.
  IF TG_OP = 'UPDATE' AND NEW."type" <> OLD."type" THEN
    IF NEW."type" <> 'epic' AND EXISTS (
      SELECT 1 FROM "ticket" WHERE "parent_id" = NEW."id" AND "type"::text IN ('story', 'task', 'milestone')
    ) THEN
      RAISE EXCEPTION 'ticket_hierarchy:epic_has_children' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."type"::text NOT IN ('story', 'task', 'milestone') AND EXISTS (
      SELECT 1 FROM "ticket" WHERE "parent_id" = NEW."id" AND "type" = 'subtask'
    ) THEN
      RAISE EXCEPTION 'ticket_hierarchy:has_subtasks' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
