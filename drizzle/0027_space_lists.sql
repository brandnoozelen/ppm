CREATE TABLE "space_folder" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"sort" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "space_folder_id_workspaceId_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "space_folder_id_projectId_unique" UNIQUE("id","project_id"),
	CONSTRAINT "space_folder_name_not_blank" CHECK (btrim("space_folder"."name") <> '')
);
--> statement-breakpoint
CREATE TABLE "task_list" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"folder_id" uuid,
	"name" varchar(100) NOT NULL,
	"sort" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_list_id_workspaceId_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "task_list_id_projectId_unique" UNIQUE("id","project_id"),
	CONSTRAINT "task_list_name_not_blank" CHECK (btrim("task_list"."name") <> '')
);
--> statement-breakpoint
ALTER TABLE "external_ref" DROP CONSTRAINT "external_ref_entity_type";--> statement-breakpoint
ALTER TABLE "ticket" ADD COLUMN "list_id" uuid;--> statement-breakpoint
ALTER TABLE "space_folder" ADD CONSTRAINT "space_folder_project_id_workspace_id_project_id_workspace_id_fk" FOREIGN KEY ("project_id","workspace_id") REFERENCES "public"."project"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_list" ADD CONSTRAINT "task_list_project_id_workspace_id_project_id_workspace_id_fk" FOREIGN KEY ("project_id","workspace_id") REFERENCES "public"."project"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_list" ADD CONSTRAINT "task_list_folder_id_project_id_space_folder_id_project_id_fk" FOREIGN KEY ("folder_id","project_id") REFERENCES "public"."space_folder"("id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "space_folder_project_id_index" ON "space_folder" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "task_list_project_id_index" ON "task_list" USING btree ("project_id");--> statement-breakpoint
ALTER TABLE "ticket" ADD CONSTRAINT "ticket_list_id_project_id_task_list_id_project_id_fk" FOREIGN KEY ("list_id","project_id") REFERENCES "public"."task_list"("id","project_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ticket_list_id_index" ON "ticket" USING btree ("list_id");--> statement-breakpoint
ALTER TABLE "external_ref" ADD CONSTRAINT "external_ref_entity_type" CHECK ("external_ref"."entity_type" in ('space', 'folder', 'list', 'task', 'comment', 'field'));--> statement-breakpoint
-- Custom (ADR 018): deleting a list leaves its tasks directly in the space, deleting a folder leaves
-- its lists directly in the space. Drizzle cannot express column-list SET NULL (as for project.folder_id).
ALTER TABLE "ticket" DROP CONSTRAINT "ticket_list_id_project_id_task_list_id_project_id_fk";--> statement-breakpoint
ALTER TABLE "ticket" ADD CONSTRAINT "ticket_list_id_project_id_task_list_id_project_id_fk" FOREIGN KEY ("list_id","project_id") REFERENCES "public"."task_list"("id","project_id") ON DELETE SET NULL ("list_id");--> statement-breakpoint
ALTER TABLE "task_list" DROP CONSTRAINT "task_list_folder_id_project_id_space_folder_id_project_id_fk";--> statement-breakpoint
ALTER TABLE "task_list" ADD CONSTRAINT "task_list_folder_id_project_id_space_folder_id_project_id_fk" FOREIGN KEY ("folder_id","project_id") REFERENCES "public"."space_folder"("id","project_id") ON DELETE SET NULL ("folder_id");
