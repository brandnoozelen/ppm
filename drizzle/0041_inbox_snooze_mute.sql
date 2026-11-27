ALTER TABLE "notification" ADD COLUMN "snoozed_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_pref" ADD COLUMN "muted_notifications" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Notification types a person switched off (Sprint 11e) are dropped right here, so every producer
-- (assignments, mentions, replies, status changes, the "due tomorrow" job) honours the setting.
CREATE FUNCTION drop_muted_notification() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "user_pref" p
    WHERE p."user_id" = NEW."user_id" AND p."workspace_id" = NEW."workspace_id" AND p."muted_notifications" ? NEW."type"
  ) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "notification_muted"
  BEFORE INSERT ON "notification"
  FOR EACH ROW EXECUTE FUNCTION drop_muted_notification();
