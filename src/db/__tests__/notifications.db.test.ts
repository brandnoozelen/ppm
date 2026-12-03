// Notifications and the daily digest against Postgres; mail sending is captured, not sent.
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const sent: Array<{ to: string; subject: string; text: string }> = [];
vi.mock("@/lib/mail", () => ({ sendMail: vi.fn(async (m: { to: string; subject: string; text: string }) => void sent.push(m)) }));

const { db } = await import("@/db/client");
const schema = await import("@/db/schema");
const { createProjectWithDefaults } = await import("@/db/queries/projects");
const { createTicket, updateTicket } = await import("@/db/queries/tickets");
const { createComment } = await import("@/db/queries/ticket-parts");
const { DEFAULT_NOTIFICATION_PREFS, clearNotifications, listInbox, listNotifications, markRead, restoreNotifications, markUnread, setNotificationPrefs, snooze, unreadCount } = await import("@/db/queries/notifications");
const { runDailyDigest, runInstantMails } = await import("@/lib/digest");
const { createField } = await import("@/db/queries/custom-fields");

const run = `n${Date.now().toString(36)}`;
const ids = { users: [] as string[], ws: "" };
let anna: string, ben: string, cleo: string, projectId: string;
let statuses: Array<typeof schema.status.$inferSelect>;

beforeAll(async () => {
  [anna, ben, cleo] = [`${run}-anna`, `${run}-ben`, `${run}-cleo`];
  await db.insert(schema.user).values([anna, ben, cleo].map((id) => ({ id, name: id.split("-")[1]!, email: `${id}@${run}.de` })));
  const [ws] = await db.insert(schema.workspace).values({ name: "N", domain: `n-${run}.de`, slug: `n-${run}` }).returning();
  ids.ws = ws!.id;
  ids.users = [anna, ben, cleo];
  await db.insert(schema.membership).values([anna, ben, cleo].map((userId) => ({ workspaceId: ws!.id, userId })));
  const p = await db.transaction((tx) => createProjectWithDefaults(tx, { workspaceId: ws!.id, name: "P", key: "PRJ", color: "#FF6B5B", sort: "a0" }));
  projectId = p.project.id;
  statuses = await db.select().from(schema.status).where(eq(schema.status.projectId, projectId));
});

afterAll(async () => {
  await db.delete(schema.ticket).where(eq(schema.ticket.workspaceId, ids.ws));
  await db.delete(schema.workspace).where(eq(schema.workspace.id, ids.ws));
  await db.delete(schema.user).where(inArray(schema.user.id, ids.users));
});

const asAnna = () => ({ userId: anna, workspaceId: ids.ws });

describe("notifications", () => {
  it("notifies the assignee, never the actor", async () => {
    await createTicket(asAnna(), { projectId, title: "selbst", assigneeId: anna });
    const t = await createTicket(asAnna(), { projectId, title: "für Ben", assigneeId: ben });
    expect(await unreadCount(ids.ws, anna)).toBe(0);
    const forBen = await listNotifications(ids.ws, ben);
    expect(forBen.map((n) => [n.type, n.actorName, n.ticketTitle])).toEqual([["assigned", "anna", "für Ben"]]);

    // Ben changes the status → creator Anna hears about it, Ben (actor) does not.
    const review = statuses.find((s) => s.name === "Review")!;
    await updateTicket({ userId: ben, workspaceId: ids.ws }, t.id, { statusId: review.id });
    const forAnna = await listNotifications(ids.ws, anna);
    expect(forAnna.map((n) => [n.type, n.payload])).toEqual([["status", { to: "Review" }]]);
    expect(await unreadCount(ids.ws, ben)).toBe(1);

    await markRead(ids.ws, anna);
    expect(await unreadCount(ids.ws, anna)).toBe(0);
  });
});

describe("inbox: unread again, remind later, muted kinds (Sprint 11e)", () => {
  it("marks unread, hides a reminder until its time, drops muted kinds on insert", async () => {
    await markRead(ids.ws, cleo);
    await createTicket(asAnna(), { projectId, title: "für Cleo", assigneeId: cleo });
    const [n] = await listNotifications(ids.ws, cleo);
    await markRead(ids.ws, cleo);
    await markUnread(ids.ws, cleo, [n!.id]);
    expect(await unreadCount(ids.ws, cleo)).toBe(1);

    await snooze(ids.ws, cleo, [n!.id], new Date(Date.now() + 3600_000));
    expect(await unreadCount(ids.ws, cleo)).toBe(0);
    expect((await listNotifications(ids.ws, cleo)).some((x) => x.id === n!.id)).toBe(false);
    await snooze(ids.ws, cleo, [n!.id], new Date(Date.now() - 1000));
    expect((await listNotifications(ids.ws, cleo)).find((x) => x.id === n!.id)?.readAt).toBeNull();

    await setNotificationPrefs(ids.ws, cleo, { ...DEFAULT_NOTIFICATION_PREFS, muted: ["assigned"] });
    const before = (await listNotifications(ids.ws, cleo)).length;
    await createTicket(asAnna(), { projectId, title: "stumm", assigneeId: cleo });
    expect((await listNotifications(ids.ws, cleo)).length).toBe(before);
    await setNotificationPrefs(ids.ws, cleo, DEFAULT_NOTIFICATION_PREFS);
    await createTicket(asAnna(), { projectId, title: "wieder laut", assigneeId: cleo });
    expect((await listNotifications(ids.ws, cleo)).length).toBe(before + 1);
  });
});

describe("inbox like ClickUp (feedback 2026-11-30)", () => {
  it("shows the comment of a mention, its task status; clearing moves it to Gelöscht and back", async () => {
    const t = await createTicket(asAnna(), { projectId, title: "Kommentar-Test" });
    await createComment(asAnna(), t.id, `@[ben](${ben}) **Vielen Dank.** Ist alles fein!`);
    const before = await unreadCount(ids.ws, ben);
    const [m] = (await listInbox(ids.ws, ben)).filter((n) => n.ticketId === t.id);
    expect(m).toMatchObject({ type: "mention", ticketTitle: "Kommentar-Test", actorName: "anna", clearedAt: null, status: { category: "open" } });
    expect(m!.excerpt).toContain("Vielen Dank.");

    await clearNotifications(ids.ws, ben, [m!.id]);
    expect(await unreadCount(ids.ws, ben)).toBe(before - 1);
    expect((await listNotifications(ids.ws, ben)).some((n) => n.id === m!.id)).toBe(false);
    const cleared = (await listInbox(ids.ws, ben)).find((n) => n.id === m!.id)!;
    expect(cleared.clearedAt).not.toBeNull();
    expect(cleared.readAt).not.toBeNull();
    // Nobody else can clear it.
    await restoreNotifications(ids.ws, anna, [m!.id]);
    expect((await listInbox(ids.ws, ben)).find((n) => n.id === m!.id)!.clearedAt).not.toBeNull();
    await restoreNotifications(ids.ws, ben, [m!.id]);
    expect((await listInbox(ids.ws, ben)).find((n) => n.id === m!.id)!.clearedAt).toBeNull();
  });
});

describe("daily digest", () => {
  it("sends one mail per person with news, adds due-tomorrow reminders once, respects opt-out", async () => {
    // Fix "now" at 08:00 Berlin; Cleo has a ticket due tomorrow and opted out of mails.
    const now = new Date();
    const berlinToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(now);
    const tomorrow = new Date(`${berlinToday}T00:00:00Z`);
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    await createTicket({ userId: cleo, workspaceId: ids.ws }, { projectId, title: "morgen fällig", assigneeId: cleo, dueDate: tomorrow.toISOString().slice(0, 10) });
    await setNotificationPrefs(ids.ws, cleo, { ...DEFAULT_NOTIFICATION_PREFS, email: "off" });
    // Anna has read all her news but has an overdue task and one due today (like ClickUp's Daily Summary).
    const past = new Date(`${berlinToday}T00:00:00Z`);
    past.setUTCDate(past.getUTCDate() - 3);
    await createTicket(asAnna(), { projectId, title: "längst fällig", assigneeId: cleo, dueDate: past.toISOString().slice(0, 10) }).then((t) =>
      db.insert(schema.ticketAssignee).values({ ticketId: t.id, workspaceId: ids.ws, userId: anna }),
    );
    await createTicket(asAnna(), { projectId, title: "heute fällig", assigneeId: anna, dueDate: berlinToday });
    await createTicket(asAnna(), { projectId, title: "erledigt", assigneeId: anna, dueDate: berlinToday, statusId: statuses.find((s) => s.category === "done")!.id });
    await markRead(ids.ws, anna);

    sent.length = 0;
    const first = await runDailyDigest(now, { force: true });
    expect(first.reminders).toBeGreaterThanOrEqual(1);
    const recipients = sent.filter((m) => m.to.endsWith(`@${run}.de`)).map((m) => m.to.split("@")[0]).sort();
    expect(recipients).toEqual([`${run}-anna`, `${run}-ben`]); // Cleo opted out
    expect(sent.find((m) => m.to.startsWith(`${run}-ben`))!.text).toContain("hat dir PRJ-2 „für Ben“ zugewiesen");
    const forAnna = sent.find((m) => m.to.startsWith(`${run}-anna`))!;
    expect(forAnna.subject).toBe("Tageszusammenfassung | N");
    expect(forAnna.text).toContain("Heute fällig: 1 · Morgen: 0 · Überfällig: 1");
    expect(forAnna.text).toContain("längst fällig");
    expect(forAnna.text).not.toContain("erledigt");
    expect(forAnna.text).not.toContain("Neuigkeiten");

    const cleoNotes = await listNotifications(ids.ws, cleo);
    expect(cleoNotes.filter((n) => n.type === "due_tomorrow")).toHaveLength(1);

    sent.length = 0;
    await runDailyDigest(now, { force: true });
    expect(sent.filter((m) => m.to.endsWith(`@${run}.de`))).toEqual([]);
    const again = await db.select().from(schema.notification).where(and(eq(schema.notification.userId, cleo), eq(schema.notification.type, "due_tomorrow")));
    expect(again).toHaveLength(1);
  }, 60_000); // runs over every workspace in the test database
});

describe("instant e-mails (ADR 015)", () => {
  it("mails unread news once, after the delay, outside the quiet time; daily people are left out", async () => {
    const dora = `${run}-dora`;
    await db.insert(schema.user).values({ id: dora, name: "dora", email: `${dora}@${run}.de`, timezone: "Europe/Berlin" });
    ids.users.push(dora);
    await db.insert(schema.membership).values({ workspaceId: ids.ws, userId: dora });
    await setNotificationPrefs(ids.ws, dora, { ...DEFAULT_NOTIFICATION_PREFS, email: "instant" });
    await createTicket(asAnna(), { projectId, title: "sofort", assigneeId: dora });
    const mailsTo = (who: string) => sent.filter((m) => m.to.startsWith(who)).length;

    sent.length = 0;
    await runInstantMails(new Date()); // too early: the notification is younger than the delay
    expect(mailsTo(dora)).toBe(0);

    const later = new Date(Date.now() + 5 * 60_000);
    await runInstantMails(later);
    expect(mailsTo(dora)).toBe(1);
    expect(sent.find((m) => m.to.startsWith(dora))!.text).toContain("„sofort“");
    expect(mailsTo(`${run}-ben`)).toBe(0); // Ben gets the daily digest

    await runInstantMails(new Date(later.getTime() + 60_000)); // never twice
    expect(mailsTo(dora)).toBe(1);

    // Quiet all day (00:00–23:59): nothing is sent, the news waits.
    await setNotificationPrefs(ids.ws, dora, { ...DEFAULT_NOTIFICATION_PREFS, email: "instant", quietStart: "00:00", quietEnd: "23:59" });
    await createTicket(asAnna(), { projectId, title: "nachts", assigneeId: dora });
    sent.length = 0;
    const night = new Date(Date.now() + 5 * 60_000);
    await runInstantMails(night);
    expect(mailsTo(dora)).toBe(0);
    const [waiting] = await db.select({ emailedAt: schema.notification.emailedAt }).from(schema.notification).where(and(eq(schema.notification.userId, dora), eq(schema.notification.workspaceId, ids.ws))).orderBy(schema.notification.createdAt);
    expect(waiting).toBeDefined();
  });
});

describe("more kinds like ClickUp (feedback 2026-12-03)", () => {
  it("due date and field changes reach the people of the task; field changes are 'Andere'", async () => {
    const eva = `${run}-eva`;
    await db.insert(schema.user).values({ id: eva, name: "eva", email: `${eva}@${run}.de` });
    ids.users.push(eva);
    await db.insert(schema.membership).values({ workspaceId: ids.ws, userId: eva });
    const field = await createField(ids.ws, { name: "Anlieferung", type: "text", spaceIds: null });
    const t = await createTicket(asAnna(), { projectId, title: "Belegexemplar", assigneeId: eva });
    await markRead(ids.ws, eva);
    await updateTicket(asAnna(), t.id, { dueDate: "2026-12-19", fields: { [field.id]: "avisiert" } });
    const notes = (await listNotifications(ids.ws, eva)).filter((n) => n.ticketTitle === "Belegexemplar" && n.type !== "assigned");
    expect(notes.map((n) => [n.type, n.payload]).sort()).toEqual([
      ["due_changed", { due: "2026-12-19" }],
      ["field", { field: "Anlieferung", to: "avisiert" }],
    ]);
    // Anna made the change: nothing for her (she is the creator).
    expect((await listNotifications(ids.ws, anna)).filter((n) => n.ticketTitle === "Belegexemplar")).toEqual([]);
  });

  it("the daily job adds 'starts today' and 'was due' once", async () => {
    const now = new Date();
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(now);
    const y = new Date(`${today}T00:00:00Z`);
    y.setUTCDate(y.getUTCDate() - 1);
    const yesterday = y.toISOString().slice(0, 10);
    const fin = `${run}-fin`;
    await db.insert(schema.user).values({ id: fin, name: "fin", email: `${fin}@${run}.de` });
    ids.users.push(fin);
    await db.insert(schema.membership).values({ workspaceId: ids.ws, userId: fin });
    await setNotificationPrefs(ids.ws, fin, { ...DEFAULT_NOTIFICATION_PREFS, email: "off" });
    await createTicket(asAnna(), { projectId, title: "startet", assigneeId: fin, startDate: today });
    await createTicket(asAnna(), { projectId, title: "verpasst", assigneeId: fin, dueDate: yesterday });
    await createTicket(asAnna(), { projectId, title: "verpasst, aber erledigt", assigneeId: fin, dueDate: yesterday, statusId: statuses.find((s) => s.category === "done")!.id });
    await runDailyDigest(now, { force: true });
    await runDailyDigest(now, { force: true });
    const notes = (await listNotifications(ids.ws, fin)).filter((n) => n.type !== "assigned");
    expect(notes.map((n) => [n.type, n.ticketTitle, n.payload]).sort()).toEqual([
      ["overdue", "verpasst", { due: yesterday }],
      ["start_today", "startet", { start: today }],
    ]);
  }, 60_000);
});
