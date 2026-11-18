ALTER TABLE "notification" ADD COLUMN "emailed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_pref" ADD COLUMN "email_notifications" text DEFAULT 'daily' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_pref" ADD COLUMN "desktop_notifications" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user_pref" ADD COLUMN "quiet_start" varchar(5);--> statement-breakpoint
ALTER TABLE "user_pref" ADD COLUMN "quiet_end" varchar(5);--> statement-breakpoint
-- Keep the old choice (ADR 015): digest switched off → no e-mails.
UPDATE "user_pref" SET "email_notifications" = 'off' WHERE "email_digest" = false;--> statement-breakpoint
ALTER TABLE "user_pref" DROP COLUMN "email_digest";--> statement-breakpoint
ALTER TABLE "user_pref" ADD CONSTRAINT "user_pref_email_notifications" CHECK ("user_pref"."email_notifications" in ('instant', 'daily', 'off'));--> statement-breakpoint
ALTER TABLE "user_pref" ADD CONSTRAINT "user_pref_quiet_time" CHECK (("user_pref"."quiet_start" IS NULL) = ("user_pref"."quiet_end" IS NULL) AND ("user_pref"."quiet_start" IS NULL OR ("user_pref"."quiet_start" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "user_pref"."quiet_end" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')));