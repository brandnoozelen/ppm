// Subtasks, attachments, comments against Postgres. Own workspaces, removed afterwards.
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { db } = await import("@/db/client");
const schema = await import("@/db/schema");
const { createProjectWithDefaults } = await import("@/db/queries/projects");
const { createTicket, listTickets } = await import("@/db/queries/tickets");
const parts = await import("@/db/queries/ticket-parts");
const { openFile, sweepOrphans } = await import("@/lib/file-store");
const { MAX_FILE_BYTES, MAX_SUBTASKS } = await import("@/lib/limits");

const run = `p${Date.now().toString(36)}`;
const cleanup = { users: [] as string[], workspaces: [] as string[] };
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg==", "base64"));

async function setup(label: string, extraMembers: string[] = []) {
  const ownerId = `${run}-${label}`;
  const users = [ownerId, ...extraMembers.map((m) => `${run}-${label}-${m}`)];
  await db.insert(schema.user).values(users.map((id) => ({ id, name: id, email: `${id}@${run}.de` })));
  const [ws] = await db.insert(schema.workspace).values({ name: label, domain: `${label}-${run}.de`, slug: `${label}-${run}` }).returning();
  await db.insert(schema.membership).values(users.map((userId, i) => ({ workspaceId: ws!.id, userId, role: i === 0 ? ("owner" as const) : ("member" as const) })));
  cleanup.users.push(...users);
  cleanup.workspaces.push(ws!.id);
  const { project } = await db.transaction((tx) => createProjectWithDefaults(tx, { workspaceId: ws!.id, name: "P", key: "PRJ", color: "#FF6B5B", sort: "a0" }));
  const actor = { userId: ownerId, workspaceId: ws!.id };
  const t = await createTicket(actor, { projectId: project.id, title: "Mit Teilen" });
  return { actor, users, projectId: project.id, ticketId: t.id };
}

let a: Awaited<ReturnType<typeof setup>>;
let b: Awaited<ReturnType<typeof setup>>;

beforeAll(async () => {
  a = await setup("pa", ["kim"]);
  b = await setup("pb");
});

afterAll(async () => {
  await db.delete(schema.ticket).where(inArray(schema.ticket.workspaceId, cleanup.workspaces));
  await db.delete(schema.workspace).where(inArray(schema.workspace.id, cleanup.workspaces));
  await db.delete(schema.user).where(inArray(schema.user.id, cleanup.users));
});

describe("subtasks", () => {
  it("allows MAX_SUBTASKS per ticket, counts progress, rejects one more with a typed error", async () => {
    const created = [];
    for (let i = 0; i < MAX_SUBTASKS; i++) created.push(await parts.createSubtask(a.actor, a.ticketId, `Schritt ${i + 1}`));
    await parts.updateSubtask(a.actor, created[0]!.id, { done: true });
    await parts.updateSubtask(a.actor, created[1]!.id, { done: true });
    await expect(parts.createSubtask(a.actor, a.ticketId, "zu viel")).rejects.toMatchObject({ code: "max_subtasks" });
    const row = (await listTickets(a.actor.workspaceId, a.projectId, a.actor.userId)).find((t) => t.id === a.ticketId)!;
    expect([row.subtaskDone, row.subtaskTotal]).toEqual([2, MAX_SUBTASKS]);
  });

  it("is invisible to other workspaces", async () => {
    const [one] = await parts.listSubtasks(a.actor.workspaceId, a.ticketId);
    await expect(parts.updateSubtask(b.actor, one!.id, { done: false })).rejects.toMatchObject({ code: "not_found" });
    expect(await parts.listSubtasks(b.actor.workspaceId, a.ticketId)).toEqual([]);
  });
});

describe("attachments", () => {
  const read = async (f: Awaited<ReturnType<typeof parts.getAttachmentFile>>) =>
    f?.data ? Buffer.from(f.data) : f?.stream ? Buffer.from(await new Response(f.stream).arrayBuffer()) : null;

  it("stores a real PNG in the file store with its sniffed size, only inside the workspace", async () => {
    const row = await parts.createAttachment(a.actor, a.ticketId, { bytes: PNG, fileName: "../../etc/passwd.png" });
    expect(row).toMatchObject({ mime: "image/png", width: 3, height: 2, bytes: PNG.byteLength, fileName: "....etcpasswd.png" });
    expect((await read(await parts.getAttachmentFile(a.actor.workspaceId, row.key, a.actor.userId)))?.equals(Buffer.from(PNG))).toBe(true);
    expect(await parts.getAttachmentFile(b.actor.workspaceId, row.key, b.actor.userId)).toBeNull();
    const [stored] = await db.select({ data: schema.attachment.data }).from(schema.attachment).where(eq(schema.attachment.id, row.id));
    expect(stored!.data).toBeNull();
  });

  it("stores documents by extension and streams them", async () => {
    const pdf = new TextEncoder().encode("%PDF-1.7\n" + "x".repeat(300_000));
    const stream = new Blob([pdf]).stream();
    const row = await parts.createAttachment(a.actor, a.ticketId, { stream, fileName: "Briefing Q4.pdf" });
    expect(row).toMatchObject({ mime: "application/pdf", width: null, height: null, bytes: pdf.byteLength });
    expect((await read(await parts.getAttachmentFile(a.actor.workspaceId, row.key, a.actor.userId)))?.byteLength).toBe(pdf.byteLength);
  });

  it("rejects fake images, programs, unknown types and files over the limit", async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    await expect(parts.createAttachment(a.actor, a.ticketId, { bytes: svg, fileName: "bild.png" })).rejects.toMatchObject({ code: "invalid_image" });
    await expect(parts.createAttachment(a.actor, a.ticketId, { bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0]), fileName: "rechnung.pdf" })).rejects.toMatchObject({ code: "type_not_allowed" });
    await expect(parts.createAttachment(a.actor, a.ticketId, { bytes: new Uint8Array([1, 2, 3]), fileName: "tool.exe" })).rejects.toMatchObject({ code: "type_not_allowed" });
    await expect(parts.createAttachment(a.actor, a.ticketId, { bytes: new Uint8Array(MAX_FILE_BYTES + 1), fileName: "gross.zip" })).rejects.toMatchObject({ code: "too_large" });
  });

  it("serves old images kept in Postgres (ADR 002)", async () => {
    const [row] = await db
      .insert(schema.attachment)
      .values({ workspaceId: a.actor.workspaceId, ticketId: a.ticketId, key: crypto.randomUUID(), fileName: "alt.png", data: Buffer.from(PNG), mime: "image/png", bytes: PNG.byteLength, width: 3, height: 2, uploadedBy: a.actor.userId })
      .returning();
    expect((await read(await parts.getAttachmentFile(a.actor.workspaceId, row!.key, a.actor.userId)))?.equals(Buffer.from(PNG))).toBe(true);
  });

  it("deleting removes the file; the sweep removes files whose ticket is gone", async () => {
    const one = await parts.createAttachment(a.actor, a.ticketId, { bytes: PNG, fileName: "weg.png" });
    await parts.deleteAttachment(a.actor, one.id, true);
    expect(await openFile(a.actor.workspaceId, one.key)).toBeNull();

    const t = await createTicket(a.actor, { projectId: a.projectId, title: "Wird gelöscht" });
    const two = await parts.createAttachment(a.actor, t.id, { bytes: PNG, fileName: "verwaist.png" });
    await db.delete(schema.ticket).where(eq(schema.ticket.id, t.id));
    expect(await openFile(a.actor.workspaceId, two.key)).not.toBeNull();
    await sweepOrphans(async (ws, keys) => {
      const rows = await db.select({ key: schema.attachment.key }).from(schema.attachment).where(and(eq(schema.attachment.workspaceId, ws), inArray(schema.attachment.key, keys)));
      return new Set(rows.map((r) => r.key));
    }, 0);
    expect(await openFile(a.actor.workspaceId, two.key)).toBeNull();
    const kept = (await parts.listAttachments(a.actor.workspaceId, a.ticketId)).find((x) => x.fileName === "Briefing Q4.pdf")!;
    expect(await openFile(a.actor.workspaceId, kept.key)).not.toBeNull();
  });

  it("cannot attach to a ticket of another workspace", async () => {
    await expect(parts.createAttachment(b.actor, a.ticketId, { bytes: PNG, fileName: "x.png" })).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("deleting attachments (uploader, ticket author, admin)", () => {
  it("allows the uploader, the ticket author and admins – nobody else", async () => {
    const c = await setup("pc", ["kim", "lea"]);
    const [, kim, lea] = c.users as [string, string, string];
    const as = (userId: string) => ({ userId, workspaceId: c.actor.workspaceId });
    // The owner (c.actor) authored the ticket.
    const kims = await parts.createAttachment(as(kim), c.ticketId, { bytes: PNG, fileName: "kim.png" });
    await expect(parts.deleteAttachment(as(lea), kims.id, false)).rejects.toMatchObject({ code: "forbidden" });
    await parts.deleteAttachment(as(kim), kims.id, false); // uploader

    const leas = await parts.createAttachment(as(lea), c.ticketId, { bytes: PNG, fileName: "lea.png" });
    await parts.deleteAttachment(c.actor, leas.id, false); // ticket author

    const again = await parts.createAttachment(as(kim), c.ticketId, { bytes: PNG, fileName: "kim2.png" });
    await parts.deleteAttachment(as(lea), again.id, true); // admin
    expect(await parts.listAttachments(c.actor.workspaceId, c.ticketId)).toEqual([]);

    expect(await parts.canManageAttachments(c.actor.workspaceId, c.ticketId, c.actor.userId, false)).toBe(true);
    expect(await parts.canManageAttachments(c.actor.workspaceId, c.ticketId, lea, false)).toBe(false);
    expect(await parts.canManageAttachments(c.actor.workspaceId, c.ticketId, lea, true)).toBe(true);
  });

  it("cannot delete attachments of another workspace", async () => {
    const row = await parts.createAttachment(a.actor, a.ticketId, { bytes: PNG, fileName: "fremd.png" });
    await expect(parts.deleteAttachment(b.actor, row.id, true)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("comments", () => {
  it("notifies mentioned members only (not self, not outsiders)", async () => {
    const kim = a.users[1]!;
    const outsider = b.actor.userId;
    await parts.createComment(a.actor, a.ticketId, `Hallo @[Kim](${kim}), @[Ich](${a.actor.userId}) und @[Fremd](${outsider})`);
    const notes = await db
      .select({ userId: schema.notification.userId, type: schema.notification.type })
      .from(schema.notification)
      .where(and(eq(schema.notification.ticketId, a.ticketId)));
    expect(notes).toEqual([{ userId: kim, type: "mention" }]);
  });

  it("only the author edits; author or admin deletes", async () => {
    const kimActor = { userId: a.users[1]!, workspaceId: a.actor.workspaceId };
    const c = await parts.createComment(kimActor, a.ticketId, "Von Kim");
    await expect(parts.updateComment(a.actor, c.id, "überschrieben")).rejects.toMatchObject({ code: "forbidden" });
    await expect(parts.deleteComment(a.actor, c.id, false)).rejects.toMatchObject({ code: "forbidden" });
    await parts.deleteComment(a.actor, c.id, true);
    expect((await parts.listComments(a.actor.workspaceId, a.ticketId)).some((x) => x.id === c.id)).toBe(false);
  });

  it("a comment may be only files; without text and without a file of one's own it is refused", async () => {
    const file = await parts.createAttachment(a.actor, a.ticketId, { bytes: PNG, fileName: "nur-bild.png" });
    const c = await parts.createComment(a.actor, a.ticketId, "", null, [file.id]);
    expect(c.body).toBe("");
    const linked = (await parts.listAttachments(a.actor.workspaceId, a.ticketId)).find((x) => x.id === file.id);
    expect(linked?.commentId).toBe(c.id);
    // Empty and nothing to link (no files, or a file already used / someone else's): nothing is saved.
    const before = (await parts.listComments(a.actor.workspaceId, a.ticketId)).length;
    await expect(parts.createComment(a.actor, a.ticketId, "   ")).rejects.toMatchObject({ code: "empty_comment" });
    await expect(parts.createComment(a.actor, a.ticketId, "", null, [file.id])).rejects.toMatchObject({ code: "empty_comment" });
    const kimFile = await parts.createAttachment({ userId: a.users[1]!, workspaceId: a.actor.workspaceId }, a.ticketId, { bytes: PNG, fileName: "kim.png" });
    await expect(parts.createComment(a.actor, a.ticketId, "", null, [kimFile.id])).rejects.toMatchObject({ code: "empty_comment" });
    expect((await parts.listComments(a.actor.workspaceId, a.ticketId)).length).toBe(before);
  });
});

describe("replies and reactions (Sprint 11e)", () => {
  it("a reply hangs on the top-level comment and notifies its author; reactions toggle per person", async () => {
    const kim = { userId: a.users[1]!, workspaceId: a.actor.workspaceId };
    const top = await parts.createComment(a.actor, a.ticketId, "Frage an alle");
    const reply = await parts.createComment(kim, a.ticketId, "Antwort", top.id);
    expect(reply.parentId).toBe(top.id);
    // A reply to a reply goes to the thread's top comment.
    const nested = await parts.createComment(a.actor, a.ticketId, "Danke", reply.id);
    expect(nested.parentId).toBe(top.id);
    const notes = await db.select().from(schema.notification).where(and(eq(schema.notification.userId, a.actor.userId), eq(schema.notification.type, "reply")));
    expect(notes).toHaveLength(1);
    // Replies only within the same task.
    const other = await createTicket(a.actor, { projectId: a.projectId, title: "Andere" });
    await expect(parts.createComment(a.actor, other.id, "falsch", top.id)).rejects.toThrow();

    expect((await parts.toggleReaction(kim, top.id, "👍")).reactions).toEqual([{ emoji: "👍", userIds: [kim.userId] }]);
    expect((await parts.toggleReaction(a.actor, top.id, "👍")).reactions).toEqual([{ emoji: "👍", userIds: [kim.userId, a.actor.userId] }]);
    expect((await parts.toggleReaction(kim, top.id, "👍")).reactions).toEqual([{ emoji: "👍", userIds: [a.actor.userId] }]);
    await expect(parts.toggleReaction(kim, top.id, "💩")).rejects.toThrow();
    await expect(parts.toggleReaction(b.actor, top.id, "👍")).rejects.toThrow();
    // Deleting the top comment removes its replies.
    await parts.deleteComment(a.actor, top.id, true);
    expect((await parts.listComments(a.actor.workspaceId, a.ticketId)).some((c) => c.id === reply.id)).toBe(false);
  });
});

describe("searchTickets", () => {
  it("finds by word prefix, German stem and exact key – only in the own workspace", async () => {
    const { searchTickets, toPrefixQuery } = await import("@/db/queries/search");
    const { createTicket } = await import("@/db/queries/tickets");
    const t = await createTicket(a.actor, { projectId: a.projectId, title: "Herbstkampagne Banner gestalten" });
    expect(toPrefixQuery("bann'; drop table--")).toBe("bann:* & drop:* & table:*");
    expect((await searchTickets(a.actor.workspaceId, a.actor.userId, "herbstk")).map((h) => h.id)).toContain(t.id);
    expect((await searchTickets(a.actor.workspaceId, a.actor.userId, "Banners")).map((h) => h.id)).toContain(t.id);
    expect((await searchTickets(a.actor.workspaceId, a.actor.userId, `prj-${t.number}`)).map((h) => h.id)).toEqual([t.id]);
    expect(await searchTickets(b.actor.workspaceId, b.actor.userId, "herbstk")).toEqual([]);
  });
});
