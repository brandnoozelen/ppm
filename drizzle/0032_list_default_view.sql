ALTER TABLE "user_pref" ALTER COLUMN "default_view" SET DEFAULT 'list';--> statement-breakpoint
-- Owner's wish 2026-11-25: spaces open as a list for everyone; the board stays one click away.
UPDATE "user_pref" SET "default_view" = 'list' WHERE "default_view" <> 'list';
