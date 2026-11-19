ALTER TABLE "activity" DROP CONSTRAINT "activity_ticket_id_ticket_id_fk";
--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "actor_name" varchar(200);--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "entity" varchar(20) DEFAULT 'task' NOT NULL;--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "activity" ADD COLUMN "subject" varchar(600);--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_ticket_id_ticket_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."ticket"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_workspace_id_project_id_created_at_index" ON "activity" USING btree ("workspace_id","project_id","created_at");--> statement-breakpoint
-- Custom (ADR 019): every activity row knows its space, a readable subject and the person's name –
-- also when written by code that only passes the ticket (all existing writers).
CREATE OR REPLACE FUNCTION activity_fill() RETURNS trigger AS $$
DECLARE
  p_id uuid;
  subj text;
BEGIN
  IF NEW.ticket_id IS NOT NULL AND (NEW.project_id IS NULL OR NEW.subject IS NULL) THEN
    SELECT t.project_id, p.key || '-' || t.number || ' · ' || t.title INTO p_id, subj
      FROM ticket t JOIN project p ON p.id = t.project_id WHERE t.id = NEW.ticket_id;
    NEW.project_id := coalesce(NEW.project_id, p_id);
    NEW.subject := coalesce(NEW.subject, left(subj, 600));
  END IF;
  IF NEW.actor_id IS NOT NULL AND NEW.actor_name IS NULL THEN
    SELECT left(u.name, 200) INTO NEW.actor_name FROM "user" u WHERE u.id = NEW.actor_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER activity_fill BEFORE INSERT ON activity FOR EACH ROW EXECUTE FUNCTION activity_fill();--> statement-breakpoint
UPDATE activity a SET project_id = t.project_id, subject = left(p.key || '-' || t.number || ' · ' || t.title, 600)
  FROM ticket t JOIN project p ON p.id = t.project_id WHERE t.id = a.ticket_id;--> statement-breakpoint
UPDATE activity a SET actor_name = left(u.name, 200) FROM "user" u WHERE u.id = a.actor_id;--> statement-breakpoint
UPDATE activity SET entity = 'integration' WHERE ticket_id IS NULL;
