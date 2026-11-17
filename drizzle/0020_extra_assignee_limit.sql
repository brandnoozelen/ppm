-- Further people on a ticket (ADR 009), second line of defence behind src/db/queries/tickets.ts.
-- Keep the number in sync with MAX_EXTRA_ASSIGNEES (src/lib/limits.ts).
-- The ticket row is locked FOR UPDATE so concurrent inserts cannot both pass the count.

CREATE FUNCTION enforce_ticket_assignee() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  main_assignee text;
BEGIN
  SELECT "assignee_id" INTO main_assignee FROM "ticket"
    WHERE "id" = NEW."ticket_id" AND "workspace_id" = NEW."workspace_id" FOR UPDATE;
  IF main_assignee IS NOT DISTINCT FROM NEW."user_id" THEN
    RAISE EXCEPTION 'ticket_assignee:is_main_assignee' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT count(*) FROM "ticket_assignee" WHERE "ticket_id" = NEW."ticket_id") >= 9 THEN
    RAISE EXCEPTION 'max_extra_assignees: a ticket can have at most 9 further people'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER "ticket_assignee_rules"
  BEFORE INSERT ON "ticket_assignee"
  FOR EACH ROW EXECUTE FUNCTION enforce_ticket_assignee();
--> statement-breakpoint

-- A person who becomes the main assignee leaves the list of further people.
CREATE FUNCTION ticket_main_assignee_not_extra() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."assignee_id" IS NOT NULL THEN
    DELETE FROM "ticket_assignee" WHERE "ticket_id" = NEW."id" AND "user_id" = NEW."assignee_id";
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER "ticket_main_assignee_not_extra"
  AFTER UPDATE OF "assignee_id" ON "ticket"
  FOR EACH ROW WHEN (NEW."assignee_id" IS DISTINCT FROM OLD."assignee_id")
  EXECUTE FUNCTION ticket_main_assignee_not_extra();
