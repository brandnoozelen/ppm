ALTER TABLE "external_ref" ADD COLUMN "external_anchor_id" varchar(100);--> statement-breakpoint
ALTER TABLE "space_folder" ADD COLUMN "is_template" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket" ADD COLUMN "timing_anchor_id" uuid;--> statement-breakpoint
ALTER TABLE "ticket" ADD COLUMN "timing_rule" varchar(100);--> statement-breakpoint
ALTER TABLE "ticket" ADD CONSTRAINT "ticket_timing_anchor_id_project_id_ticket_id_project_id_fk" FOREIGN KEY ("timing_anchor_id","project_id") REFERENCES "public"."ticket"("id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ticket_timing_anchor_id_index" ON "ticket" USING btree ("timing_anchor_id");--> statement-breakpoint
ALTER TABLE "ticket" ADD CONSTRAINT "ticket_timing_not_self" CHECK ("ticket"."timing_anchor_id" IS NULL OR "ticket"."timing_anchor_id" <> "ticket"."id");--> statement-breakpoint
-- Custom (ADR 022): deleting a key date leaves the tasks that hung on it with their dates and rule.
-- Drizzle cannot express column-list SET NULL (as in 0027).
ALTER TABLE "ticket" DROP CONSTRAINT "ticket_timing_anchor_id_project_id_ticket_id_project_id_fk";--> statement-breakpoint
ALTER TABLE "ticket" ADD CONSTRAINT "ticket_timing_anchor_id_project_id_ticket_id_project_id_fk" FOREIGN KEY ("timing_anchor_id","project_id") REFERENCES "public"."ticket"("id","project_id") ON DELETE SET NULL ("timing_anchor_id");
