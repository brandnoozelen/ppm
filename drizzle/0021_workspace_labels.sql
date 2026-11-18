-- Labels belong to the whole workspace (ADR 010). Existing labels are kept; labels with the same
-- name (ignoring case and outer spaces) in several projects of a workspace merge into one: the one
-- on most tickets wins (its color stays), ties by id. Tickets keep every label they had.

-- 1) ticket_label gets workspace_id (filled from the ticket) before anything is dropped.
ALTER TABLE "ticket_label" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
UPDATE "ticket_label" tl SET "workspace_id" = t."workspace_id" FROM "ticket" t WHERE t."id" = tl."ticket_id";--> statement-breakpoint
ALTER TABLE "ticket_label" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint

-- 2) The project binding goes (it would block moving tickets onto a label of another project).
ALTER TABLE "ticket_label" DROP CONSTRAINT "ticket_label_ticket_id_project_id_ticket_id_project_id_fk";--> statement-breakpoint
ALTER TABLE "ticket_label" DROP CONSTRAINT "ticket_label_label_id_project_id_label_id_project_id_fk";--> statement-breakpoint
ALTER TABLE "label" DROP CONSTRAINT "label_projectId_name_unique";--> statement-breakpoint
ALTER TABLE "label" DROP CONSTRAINT "label_id_projectId_unique";--> statement-breakpoint
ALTER TABLE "label" DROP CONSTRAINT "label_project_id_workspace_id_project_id_workspace_id_fk";--> statement-breakpoint
ALTER TABLE "label" DROP COLUMN "project_id";--> statement-breakpoint
ALTER TABLE "ticket_label" DROP COLUMN "project_id";--> statement-breakpoint

-- 3) Merge duplicates.
CREATE TEMP TABLE "label_merge" AS
  WITH ranked AS (
    SELECT l."id", l."workspace_id", lower(btrim(l."name")) AS "norm",
      row_number() OVER (
        PARTITION BY l."workspace_id", lower(btrim(l."name"))
        ORDER BY (SELECT count(*) FROM "ticket_label" tl WHERE tl."label_id" = l."id") DESC, l."id"
      ) AS "rank"
    FROM "label" l
  )
  SELECT d."id" AS "old_id", k."id" AS "keep_id"
  FROM ranked d JOIN ranked k ON k."workspace_id" = d."workspace_id" AND k."norm" = d."norm" AND k."rank" = 1
  WHERE d."rank" > 1;--> statement-breakpoint
INSERT INTO "ticket_label" ("ticket_id", "label_id", "workspace_id")
  SELECT tl."ticket_id", m."keep_id", tl."workspace_id"
  FROM "ticket_label" tl JOIN "label_merge" m ON m."old_id" = tl."label_id"
  ON CONFLICT DO NOTHING;--> statement-breakpoint
DELETE FROM "ticket_label" WHERE "label_id" IN (SELECT "old_id" FROM "label_merge");--> statement-breakpoint
DELETE FROM "label" WHERE "id" IN (SELECT "old_id" FROM "label_merge");--> statement-breakpoint
DROP TABLE "label_merge";--> statement-breakpoint
UPDATE "label" SET "name" = btrim("name") WHERE "name" <> btrim("name");--> statement-breakpoint

-- 4) New constraints on the workspace.
ALTER TABLE "label" ADD CONSTRAINT "label_id_workspaceId_unique" UNIQUE("id","workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "label_workspace_name_ci" ON "label" USING btree ("workspace_id",lower("name"));--> statement-breakpoint
ALTER TABLE "label" ADD CONSTRAINT "label_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_label" ADD CONSTRAINT "ticket_label_ticket_id_workspace_id_ticket_id_workspace_id_fk" FOREIGN KEY ("ticket_id","workspace_id") REFERENCES "public"."ticket"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_label" ADD CONSTRAINT "ticket_label_label_id_workspace_id_label_id_workspace_id_fk" FOREIGN KEY ("label_id","workspace_id") REFERENCES "public"."label"("id","workspace_id") ON DELETE cascade ON UPDATE no action;
