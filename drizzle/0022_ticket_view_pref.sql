ALTER TABLE "user_pref" ADD COLUMN "ticket_view" text DEFAULT 'modal' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_pref" ADD COLUMN "ticket_panel_width" smallint;--> statement-breakpoint
ALTER TABLE "user_pref" ADD CONSTRAINT "user_pref_ticket_view" CHECK ("user_pref"."ticket_view" in ('modal', 'panel'));--> statement-breakpoint
ALTER TABLE "user_pref" ADD CONSTRAINT "user_pref_ticket_panel_width" CHECK ("user_pref"."ticket_panel_width" is null or "user_pref"."ticket_panel_width" between 360 and 1200);