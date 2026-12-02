CREATE TABLE "ticket_group_assignee" (
	"ticket_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_group_assignee_ticket_id_group_id_pk" PRIMARY KEY("ticket_id","group_id")
);
--> statement-breakpoint
CREATE TABLE "ticket_responsible" (
	"ticket_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_responsible_ticket_id_user_id_pk" PRIMARY KEY("ticket_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "user_group" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" varchar(50) NOT NULL,
	"color" varchar(7) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_group_id_workspaceId_unique" UNIQUE("id","workspace_id")
);
--> statement-breakpoint
CREATE TABLE "user_group_member" (
	"group_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_group_member_group_id_user_id_pk" PRIMARY KEY("group_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "ticket_group_assignee" ADD CONSTRAINT "ticket_group_assignee_ticket_id_workspace_id_ticket_id_workspace_id_fk" FOREIGN KEY ("ticket_id","workspace_id") REFERENCES "public"."ticket"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_group_assignee" ADD CONSTRAINT "ticket_group_assignee_group_id_workspace_id_user_group_id_workspace_id_fk" FOREIGN KEY ("group_id","workspace_id") REFERENCES "public"."user_group"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_responsible" ADD CONSTRAINT "ticket_responsible_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_responsible" ADD CONSTRAINT "ticket_responsible_ticket_id_workspace_id_ticket_id_workspace_id_fk" FOREIGN KEY ("ticket_id","workspace_id") REFERENCES "public"."ticket"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_group" ADD CONSTRAINT "user_group_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_group_member" ADD CONSTRAINT "user_group_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_group_member" ADD CONSTRAINT "user_group_member_group_id_workspace_id_user_group_id_workspace_id_fk" FOREIGN KEY ("group_id","workspace_id") REFERENCES "public"."user_group"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ticket_group_assignee_group_id_index" ON "ticket_group_assignee" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "ticket_responsible_user_id_index" ON "ticket_responsible" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_group_workspace_name_ci" ON "user_group" USING btree ("workspace_id",lower("name"));--> statement-breakpoint
CREATE INDEX "user_group_member_user_id_index" ON "user_group_member" USING btree ("user_id");