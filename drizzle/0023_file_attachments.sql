ALTER TABLE "attachment" DROP CONSTRAINT "attachment_mime_allowed";--> statement-breakpoint
ALTER TABLE "attachment" DROP CONSTRAINT "attachment_bytes_limit";--> statement-breakpoint
ALTER TABLE "attachment" ALTER COLUMN "data" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "attachment" ALTER COLUMN "mime" SET DATA TYPE varchar(255);--> statement-breakpoint
ALTER TABLE "attachment" ALTER COLUMN "width" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "attachment" ALTER COLUMN "height" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_db_bytes_limit" CHECK ("attachment"."data" IS NULL OR "attachment"."bytes" <= 102400);--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_bytes_limit" CHECK ("attachment"."bytes" > 0 AND "attachment"."bytes" <= 52428800);--> statement-breakpoint
-- Keep in sync with MAX_ATTACHMENTS_PER_TICKET in src/lib/limits.ts (ADR 012: 20 → 100).
CREATE OR REPLACE FUNCTION enforce_max_attachments() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "ticket" WHERE "id" = NEW."ticket_id" FOR UPDATE;
  IF (SELECT count(*) FROM "attachment" WHERE "ticket_id" = NEW."ticket_id") >= 100 THEN
    RAISE EXCEPTION 'max_attachments: a ticket can have at most 100 attachments'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
