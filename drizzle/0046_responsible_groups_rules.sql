-- Limits of ADR 024 and the longer checklist, second line of defence behind src/db/queries/.
-- Keep the numbers in sync with src/lib/limits.ts (MAX_SUBTASKS, MAX_EXTRA_RESPONSIBLES,
-- MAX_GROUPS_PER_TICKET, MAX_GROUPS_PER_WORKSPACE). Parent rows are locked FOR UPDATE so
-- concurrent inserts cannot both pass the count.

-- Checklist: 5 → 100 items per ticket (2026-12-02).
CREATE OR REPLACE FUNCTION enforce_max_subtasks() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."ticket_id" = NEW."ticket_id" THEN
    RETURN NEW;
  END IF;
  PERFORM 1 FROM "ticket" WHERE "id" = NEW."ticket_id" FOR UPDATE;
  IF (SELECT count(*) FROM "subtask" WHERE "ticket_id" = NEW."ticket_id") >= 100 THEN
    RAISE EXCEPTION 'max_subtasks: a ticket can have at most 100 subtasks'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- Further responsible people: never the creator (who always counts), at most 9.
CREATE FUNCTION enforce_ticket_responsible() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  creator text;
BEGIN
  SELECT "created_by" INTO creator FROM "ticket"
    WHERE "id" = NEW."ticket_id" AND "workspace_id" = NEW."workspace_id" FOR UPDATE;
  IF creator IS NOT DISTINCT FROM NEW."user_id" THEN
    RAISE EXCEPTION 'ticket_responsible:is_creator' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT count(*) FROM "ticket_responsible" WHERE "ticket_id" = NEW."ticket_id") >= 9 THEN
    RAISE EXCEPTION 'max_extra_responsibles: a ticket can have at most 9 further responsible people'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER "ticket_responsible_rules"
  BEFORE INSERT ON "ticket_responsible"
  FOR EACH ROW EXECUTE FUNCTION enforce_ticket_responsible();
--> statement-breakpoint

-- A creator set later (import) leaves the list of further responsible people.
CREATE FUNCTION ticket_creator_not_responsible() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."created_by" IS NOT NULL THEN
    DELETE FROM "ticket_responsible" WHERE "ticket_id" = NEW."id" AND "user_id" = NEW."created_by";
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER "ticket_creator_not_responsible"
  AFTER UPDATE OF "created_by" ON "ticket"
  FOR EACH ROW WHEN (NEW."created_by" IS DISTINCT FROM OLD."created_by")
  EXECUTE FUNCTION ticket_creator_not_responsible();
--> statement-breakpoint

-- Groups on a task: at most 5.
CREATE FUNCTION enforce_ticket_group_assignee() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "ticket" WHERE "id" = NEW."ticket_id" AND "workspace_id" = NEW."workspace_id" FOR UPDATE;
  IF (SELECT count(*) FROM "ticket_group_assignee" WHERE "ticket_id" = NEW."ticket_id") >= 5 THEN
    RAISE EXCEPTION 'max_groups_per_ticket: a ticket can have at most 5 groups'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER "ticket_group_assignee_max"
  BEFORE INSERT ON "ticket_group_assignee"
  FOR EACH ROW EXECUTE FUNCTION enforce_ticket_group_assignee();
--> statement-breakpoint

-- Groups per workspace: at most 100.
CREATE FUNCTION enforce_max_user_groups() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "workspace" WHERE "id" = NEW."workspace_id" FOR UPDATE;
  IF (SELECT count(*) FROM "user_group" WHERE "workspace_id" = NEW."workspace_id") >= 100 THEN
    RAISE EXCEPTION 'max_user_groups: a workspace can have at most 100 groups'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER "user_group_max_per_workspace"
  BEFORE INSERT ON "user_group"
  FOR EACH ROW EXECUTE FUNCTION enforce_max_user_groups();
--> statement-breakpoint

-- One-off backfill (ADR 024): the next ClickUp sync reads every task once more and brings in the
-- creator, the responsible people, the groups and the checklist items that did not fit before –
-- without touching what people edited here (SyncWriter.refreshPeople). Cleared after that run.
UPDATE "integration"
  SET "config" = "config" || '{"fullResync": true, "refreshPeople": true}'::jsonb
  WHERE "provider" = 'clickup' AND "config"->>'step' = 'done';
