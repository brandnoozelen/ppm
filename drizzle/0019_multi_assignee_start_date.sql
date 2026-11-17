CREATE TABLE "ticket_assignee" (
	"ticket_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_assignee_ticket_id_user_id_pk" PRIMARY KEY("ticket_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "ticket" ADD COLUMN "start_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ticket_assignee" ADD CONSTRAINT "ticket_assignee_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_assignee" ADD CONSTRAINT "ticket_assignee_ticket_id_workspace_id_ticket_id_workspace_id_fk" FOREIGN KEY ("ticket_id","workspace_id") REFERENCES "public"."ticket"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ticket_assignee_user_id_index" ON "ticket_assignee" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "ticket" ADD CONSTRAINT "ticket_start_not_after_due" CHECK ("ticket"."start_at" IS NULL OR "ticket"."due_at" IS NULL OR "ticket"."start_at" <= "ticket"."due_at");