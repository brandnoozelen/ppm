CREATE TABLE "ticket_list_link" (
	"ticket_id" uuid NOT NULL,
	"list_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_list_link_ticket_id_list_id_pk" PRIMARY KEY("ticket_id","list_id")
);
--> statement-breakpoint
ALTER TABLE "ticket_list_link" ADD CONSTRAINT "ticket_list_link_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_list_link" ADD CONSTRAINT "ticket_list_link_ticket_id_project_id_ticket_id_project_id_fk" FOREIGN KEY ("ticket_id","project_id") REFERENCES "public"."ticket"("id","project_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_list_link" ADD CONSTRAINT "ticket_list_link_list_id_project_id_task_list_id_project_id_fk" FOREIGN KEY ("list_id","project_id") REFERENCES "public"."task_list"("id","project_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ticket_list_link_list_id_index" ON "ticket_list_link" USING btree ("list_id");