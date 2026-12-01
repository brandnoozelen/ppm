ALTER TABLE "user_pref" ALTER COLUMN "list_layout" SET DEFAULT '{"order":[],"widths":{},"fields":{},"views":{},"calcs":[]}'::jsonb;--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "view_columns" jsonb;--> statement-breakpoint
ALTER TABLE "task_list" ADD COLUMN "view_columns" jsonb;