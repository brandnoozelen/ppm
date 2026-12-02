import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProjectView } from "@/components/tickets/project-view";
import { findProjectByKey, listStatuses } from "@/db/queries/projects";
import { listLabels } from "@/db/queries/labels";
import { listFields } from "@/db/queries/custom-fields";
import { fieldsForSpace } from "@/lib/custom-fields";
import { listAssignableMembers, listTickets } from "@/db/queries/tickets";
import { listGroups } from "@/db/queries/groups";
import { listSavedViews } from "@/db/queries/views";
import { listStructure, viewColumnsOf } from "@/db/queries/lists";
import { requireMember } from "@/lib/authz";

type Props = { params: Promise<{ workspace: string; key: string }> };

async function load(params: Props["params"]) {
  const { workspace, key } = await params;
  const ctx = await requireMember({ slug: workspace });
  const project = await findProjectByKey(ctx.workspace.id, decodeURIComponent(key), ctx.user.id);
  if (!project || project.archivedAt) notFound();
  return { ctx, project };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { project } = await load(params);
  return { title: project.name };
}

export default async function ProjectPage({ params }: Props) {
  const { ctx, project } = await load(params);
  const wsId = ctx.workspace.id;
  const [tickets, statuses, members, labels, savedViews, fields, structure, viewColumns, groups] = await Promise.all([
    listTickets(wsId, project.id, ctx.user.id),
    listStatuses(wsId, project.id),
    // Personal list (ADR 023): only its owner can be responsible.
    project.ownerUserId ? listAssignableMembers(wsId).then((all) => all.filter((m) => m.id === project.ownerUserId)) : listAssignableMembers(wsId),
    listLabels(wsId),
    listSavedViews(wsId, ctx.user.id, project.id),
    listFields(wsId),
    listStructure(wsId, project.id),
    viewColumnsOf(wsId, project.id),
    // A group would show a private task to its members (ADR 023/024).
    project.ownerUserId ? Promise.resolve([]) : listGroups(wsId),
  ]);
  // Lists in sidebar order: folders first (each with its lists), then the lists directly in the space.
  const byFolder = (folderId: string | null) => structure.lists.filter((l) => l.folderId === folderId).map((l) => ({ id: l.id, name: l.name, folderId: l.folderId }));
  const lists = [...structure.folders.flatMap((f) => byFolder(f.id)), ...byFolder(null)];

  return (
    // Header (name, counts, settings, "Neues Ticket") lives in ProjectView: the counts follow the live list.
    <div className="mx-auto max-w-6xl p-4 md:p-6">
      <Suspense>
        <ProjectView
          info={{ workspaceId: wsId, slug: ctx.workspace.slug, project: { id: project.id, key: project.key, name: project.name, color: project.color, icon: project.icon }, fields: fieldsForSpace(fields, project.id), spaceFolders: structure.folders.map((f) => ({ id: f.id, name: f.name, isTemplate: f.isTemplate })), lists, viewColumns, currentUserId: ctx.user.id, groups }}
          statuses={statuses.map((s) => ({ id: s.id, name: s.name, color: s.color, category: s.category, sort: s.sort, wipLimit: s.wipLimit }))}
          members={members}
          labels={labels}
          initialTickets={tickets}
          savedViews={savedViews}
        />
      </Suspense>
    </div>
  );
}
