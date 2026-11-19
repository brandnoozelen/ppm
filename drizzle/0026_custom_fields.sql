CREATE TYPE "public"."custom_field_type" AS ENUM('text', 'number', 'date', 'checkbox', 'url', 'select', 'multi_select', 'people');--> statement-breakpoint
CREATE TABLE "custom_field" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"type" "custom_field_type" NOT NULL,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"all_spaces" boolean DEFAULT true NOT NULL,
	"sort" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "custom_field_id_workspaceId_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "custom_field_options_array" CHECK (jsonb_typeof("custom_field"."options") = 'array')
);
--> statement-breakpoint
CREATE TABLE "custom_field_space" (
	"field_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	CONSTRAINT "custom_field_space_field_id_project_id_pk" PRIMARY KEY("field_id","project_id")
);
--> statement-breakpoint
CREATE TABLE "ticket_field_value" (
	"ticket_id" uuid NOT NULL,
	"field_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_field_value_ticket_id_field_id_pk" PRIMARY KEY("ticket_id","field_id")
);
--> statement-breakpoint
ALTER TABLE "custom_field" ADD CONSTRAINT "custom_field_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_field_space" ADD CONSTRAINT "custom_field_space_field_id_workspace_id_custom_field_id_workspace_id_fk" FOREIGN KEY ("field_id","workspace_id") REFERENCES "public"."custom_field"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_field_space" ADD CONSTRAINT "custom_field_space_project_id_workspace_id_project_id_workspace_id_fk" FOREIGN KEY ("project_id","workspace_id") REFERENCES "public"."project"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_field_value" ADD CONSTRAINT "ticket_field_value_ticket_id_workspace_id_ticket_id_workspace_id_fk" FOREIGN KEY ("ticket_id","workspace_id") REFERENCES "public"."ticket"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_field_value" ADD CONSTRAINT "ticket_field_value_field_id_workspace_id_custom_field_id_workspace_id_fk" FOREIGN KEY ("field_id","workspace_id") REFERENCES "public"."custom_field"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "custom_field_workspace_name_ci" ON "custom_field" USING btree ("workspace_id",lower("name"));--> statement-breakpoint
CREATE INDEX "custom_field_space_project_id_index" ON "custom_field_space" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "ticket_field_value_field_id_index" ON "ticket_field_value" USING btree ("field_id");