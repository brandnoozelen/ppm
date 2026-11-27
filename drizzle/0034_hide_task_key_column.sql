ALTER TABLE "user_pref" ALTER COLUMN "hidden_columns" SET DEFAULT '["key"]'::jsonb;--> statement-breakpoint
-- Feedback 2026-11-27: the task ID column is off by default; people can switch it on under "Spalten".
UPDATE "user_pref" SET "hidden_columns" = "hidden_columns" || '["key"]'::jsonb WHERE NOT ("hidden_columns" ? 'key');
