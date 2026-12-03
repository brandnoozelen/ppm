// Database schema – see docs/KONZEPT.md §6 and docs/adr/001-datenmodell.md.
// Column names are snake_case in Postgres (drizzle `casing: "snake_case"`), camelCase in TS.
// Every tenant table carries `workspaceId`; children reference their parent via
// (id, workspace_id) so a row can never point into another workspace.

import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { DEFAULT_TICKET_VIEW, PANEL_MAX, PANEL_MIN, SIDE_MAX, SIDE_MIN, TICKET_VIEWS } from "../lib/ticket-view";
import { SIDEBAR_MAX, SIDEBAR_MIN } from "../lib/sidebar-width";
import { MAX_TIMING_RULE } from "../lib/timing";
import type { ThemeColors } from "../lib/theme";
import type { ListLayout } from "../lib/list-layout";
import type { ViewColumns } from "../lib/view-columns";
import { REACTIONS } from "../lib/reactions";
import { EMAIL_MODES } from "../lib/notification-prefs";
import {
  MAX_ATTACHMENT_BYTES,
  MAX_FILE_BYTES,
  MAX_LIST_NAME,
  MAX_COMMENT,
  MAX_DESCRIPTION,
  MAX_NAME,
  MAX_NEXT_PATH,
  MAX_PROJECT_KEY,
  MAX_REGISTRATION_ATTEMPTS,
  MAX_SOURCE_OTHER,
  MAX_TIMEZONE,
  MAX_TITLE,
} from "../lib/limits";
import { PREVIOUS_TOOLS, SOURCES, TEAM_TYPES, VIEWS } from "../lib/onboarding/options";
import {
  EXTERNAL_ENTITY_TYPES,
  FIELD_MAPPING_KINDS,
  INTEGRATION_PROVIDERS,
  INTEGRATION_STATUSES,
  SYNC_TRIGGERS,
  WEBHOOK_EVENT_KINDS,
  WEBHOOK_STATUSES,
} from "../lib/integrations/providers";

/** `col IN ('a', 'b', …)` for CHECK constraints from a constant list (no user input). */
const oneOf = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

const tsvector = customType<{ data: string }>({
  dataType: () => "tsvector",
});

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ---------------------------------------------------------------------------
// Auth (Better Auth core tables – field names must match Better Auth)
// ---------------------------------------------------------------------------

export const user = pgTable("user", {
  id: text().primaryKey(),
  name: text().notNull(),
  email: text().notNull().unique(),
  emailVerified: boolean().notNull().default(false),
  /** Avatar URL (KONZEPT: avatar_url). */
  image: text(),
  /** IANA time zone from the onboarding profile step (browser's Intl value, changeable). */
  timezone: varchar({ length: MAX_TIMEZONE }).notNull().default("Europe/Berlin"),
  /** Set when the person finished (or postponed) the onboarding wizard; null → /onboarding. */
  onboardedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text().primaryKey(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    token: text().notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text(),
    userAgent: text(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index().on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text().primaryKey(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: timestamp({ withTimezone: true }),
    refreshTokenExpiresAt: timestamp({ withTimezone: true }),
    scope: text(),
    password: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.identifier)],
);

// ---------------------------------------------------------------------------
// Workspace & membership
// ---------------------------------------------------------------------------

/**
 * Registration with name, address and password that is not confirmed yet (ADR 005). No user
 * exists until the link in the mail is opened and the same password is entered again. One row per
 * address – a new registration replaces the older one. Token and password only as hashes.
 */
export const pendingRegistration = pgTable(
  "pending_registration",
  {
    id: uuid().primaryKey().defaultRandom(),
    email: text().notNull().unique(),
    name: text().notNull(),
    /** Argon2id hash (older rows: Better Auth's scrypt), moved into the credential account on confirmation. */
    passwordHash: text().notNull(),
    /** SHA-256 of the link token. */
    tokenHash: text().notNull().unique(),
    /** Same-origin path to continue to after confirmation (invitation, connector login). */
    next: text(),
    failedAttempts: smallint().notNull().default(0),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.expiresAt),
    check("pending_registration_email_lower", sql`${t.email} = lower(${t.email})`),
    check("pending_registration_name_len", sql`char_length(${t.name}) between 1 and ${sql.raw(String(MAX_NAME))}`),
    check("pending_registration_next_len", sql`${t.next} is null or char_length(${t.next}) <= ${sql.raw(String(MAX_NEXT_PATH))}`),
    check("pending_registration_attempts", sql`${t.failedAttempts} between 0 and ${sql.raw(String(MAX_REGISTRATION_ATTEMPTS))}`),
  ],
);

export const memberRole = pgEnum("member_role", ["owner", "admin", "member"]);
export const memberStatus = pgEnum("member_status", ["active", "invited", "disabled"]);

export const workspace = pgTable("workspace", {
  id: uuid().primaryKey().defaultRandom(),
  name: varchar({ length: 100 }).notNull(),
  /** Verified company e-mail domain, lowercase. One workspace per domain. */
  domain: varchar({ length: 253 }).notNull().unique(),
  /** URL segment, e.g. "firma" for /firma/… */
  slug: varchar({ length: 63 }).notNull().unique(),
  color: varchar({ length: 7 }).notNull().default("#5B5BF7"),
  autoJoin: boolean().notNull().default(false),
  /** Weighted open-ticket score from which a person counts as overloaded (dashboard). */
  workloadThreshold: smallint().notNull().default(12),
  /** Set by the platform operator (/admin): members, API tokens and digests are shut out. */
  lockedAt: timestamp({ withTimezone: true }),
  /** Team area chosen in the onboarding wizard (step 3) – decides the project template. */
  teamType: text(),
  /** Set when the owner finished the wizard (template project created); null → banner. */
  onboardingCompletedAt: timestamp({ withTimezone: true }),
  /** Default colors for everybody without own colors (ADR 014, src/lib/theme.ts); null = theme Emu. */
  themeColors: jsonb().$type<ThemeColors>(),
  createdAt: createdAt(),
}, (t) => [
  check("workspace_slug_format", sql`${t.slug} ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$'`),
  check("workspace_team_type", sql`${t.teamType} is null or ${t.teamType} in (${oneOf(TEAM_TYPES)})`),
]);

export const membership = pgTable(
  "membership",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: memberRole().notNull().default("member"),
    status: memberStatus().notNull().default("active"),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.workspaceId, t.userId), index().on(t.userId)],
);

export const invitation = pgTable(
  "invitation",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    email: text().notNull(),
    role: memberRole().notNull().default("member"),
    tokenHash: text().notNull().unique(),
    invitedBy: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    acceptedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.workspaceId, t.email)],
);

// ---------------------------------------------------------------------------
// Explorer: folders & projects
// ---------------------------------------------------------------------------

export const folder = pgTable(
  "folder",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: varchar({ length: 100 }).notNull(),
    sort: text().notNull(),
  },
  (t) => [unique().on(t.id, t.workspaceId)],
);

export const project = pgTable(
  "project",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    folderId: uuid(),
    name: varchar({ length: 100 }).notNull(),
    /** Ticket key prefix, e.g. "MKT". Fixed after creation. */
    key: varchar({ length: MAX_PROJECT_KEY }).notNull(),
    color: varchar({ length: 7 }).notNull(),
    icon: varchar({ length: 16 }),
    /** Columns of the space's ClickUp list view (src/lib/view-columns.ts); null = not read (yet). */
    viewColumns: jsonb().$type<ViewColumns>(),
    /** Last issued ticket number; incremented atomically. */
    ticketSeq: integer().notNull().default(0),
    sort: text().notNull(),
    archivedAt: timestamp({ withTimezone: true }),
    /** Personal list (ADR 023): set = private space, only this person sees it and its tasks. */
    ownerUserId: text().references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.workspaceId, t.key),
    uniqueIndex("project_personal_unique").on(t.workspaceId, t.ownerUserId).where(sql`${t.ownerUserId} is not null`),
    unique().on(t.id, t.workspaceId),
    // FK (folder_id, workspace_id) → folder with ON DELETE SET NULL (folder_id)
    // lives in the custom migration – drizzle cannot express column-list SET NULL.
    check("project_key_format", sql`${t.key} ~ '^[A-Z][A-Z0-9]{1,9}$'`),
    check("project_color_format", sql`${t.color} ~ '^#[0-9A-Fa-f]{6}$'`),
  ],
);

// ---------------------------------------------------------------------------
// Folders and lists inside a space (ADR 018) – "Ordner" and "Listen" as in ClickUp
// ---------------------------------------------------------------------------

/** A folder inside a space; holds lists. Not the sidebar group (table folder). */
export const spaceFolder = pgTable(
  "space_folder",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid().notNull(),
    projectId: uuid().notNull(),
    name: varchar({ length: MAX_LIST_NAME }).notNull(),
    sort: text().notNull(),
    /** Template (ADR 022): "Ordner aus Vorlage" copies it with its lists and tasks. */
    isTemplate: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.id, t.workspaceId),
    unique().on(t.id, t.projectId),
    foreignKey({ columns: [t.projectId, t.workspaceId], foreignColumns: [project.id, project.workspaceId] }).onDelete("cascade"),
    index().on(t.projectId),
    check("space_folder_name_not_blank", sql`btrim(${t.name}) <> ''`),
  ],
);

/** A list inside a space, directly or in a folder. Tasks point to it (ticket.list_id, optional). */
export const taskList = pgTable(
  "task_list",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid().notNull(),
    projectId: uuid().notNull(),
    /** Null: the list sits directly in the space. Deleting a folder moves its lists there first. */
    folderId: uuid(),
    name: varchar({ length: MAX_LIST_NAME }).notNull(),
    /** Columns of the list's ClickUp list view (src/lib/view-columns.ts); null = not read (yet). */
    viewColumns: jsonb().$type<ViewColumns>(),
    sort: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.id, t.workspaceId),
    unique().on(t.id, t.projectId),
    foreignKey({ columns: [t.projectId, t.workspaceId], foreignColumns: [project.id, project.workspaceId] }).onDelete("cascade"),
    // ON DELETE SET NULL (folder_id) is set in migration 0027 (drizzle cannot express column-list SET NULL).
    foreignKey({ columns: [t.folderId, t.projectId], foreignColumns: [spaceFolder.id, spaceFolder.projectId] }),
    index().on(t.projectId),
    check("task_list_name_not_blank", sql`btrim(${t.name}) <> ''`),
  ],
);

export const statusCategory = pgEnum("status_category", ["open", "active", "done"]);

export const status = pgTable(
  "status",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid().notNull(),
    projectId: uuid().notNull(),
    name: varchar({ length: 50 }).notNull(),
    color: varchar({ length: 7 }).notNull(),
    category: statusCategory().notNull(),
    sort: text().notNull(),
    wipLimit: smallint(),
  },
  (t) => [
    unique().on(t.id, t.projectId),
    foreignKey({
      columns: [t.projectId, t.workspaceId],
      foreignColumns: [project.id, project.workspaceId],
    }).onDelete("cascade"),
    check("status_wip_limit_positive", sql`${t.wipLimit} IS NULL OR ${t.wipLimit} > 0`),
  ],
);

/** Labels belong to the whole workspace (ADR 010); names are unique ignoring case. */
export const label = pgTable(
  "label",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: varchar({ length: 50 }).notNull(),
    color: varchar({ length: 7 }).notNull(),
  },
  (t) => [
    uniqueIndex("label_workspace_name_ci").on(t.workspaceId, sql`lower(${t.name})`),
    unique().on(t.id, t.workspaceId),
  ],
);

// ---------------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------------

/** Hierarchy like Jira – rules in src/lib/ticket-hierarchy.ts and the trigger enforce_ticket_hierarchy. */
export const ticketType = pgEnum("ticket_type", ["epic", "story", "task", "subtask", "milestone"]);

export const ticket = pgTable(
  "ticket",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid().notNull(),
    projectId: uuid().notNull(),
    number: integer().notNull(),
    type: ticketType().notNull().default("task"),
    /**
     * Parent ticket in the same project. The FK (parent_id, project_id) → ticket (id, project_id) is
     * DEFERRABLE and lives in the custom migration 0015 together with the hierarchy and delete
     * triggers (deleting a ticket deletes its subtasks and detaches stories/tasks of a deleted epic).
     */
    parentId: uuid(),
    title: varchar({ length: MAX_TITLE }).notNull(),
    description: varchar({ length: MAX_DESCRIPTION }),
    statusId: uuid().notNull(),
    /** List inside the space (ADR 018); null = directly in the space. Same project enforced by the FK. */
    listId: uuid(),
    /** 0 = none, 1 = low, 2 = medium, 3 = high, 4 = urgent. */
    priority: smallint().notNull().default(0),
    assigneeId: text().references(() => user.id, { onDelete: "set null" }),
    dueAt: timestamp({ withTimezone: true }),
    /** Time of day for the due date, "HH:MM" Berlin time (feedback 2026-11-27, Sprint 11d); null = all day. */
    dueTime: varchar({ length: 5 }),
    /** Start day (date-only like dueAt, UTC midnight); never after dueAt. */
    startAt: timestamp({ withTimezone: true }),
    /**
     * Timing (ADR 022): the key date this task hangs on (another task of the space, its due date) and
     * the rule in words ("2 Tage vor Magazin Druck", src/lib/timing.ts). FK (timing_anchor_id,
     * project_id) with ON DELETE SET NULL (timing_anchor_id) lives in migration 0030.
     */
    timingAnchorId: uuid(),
    timingRule: varchar({ length: MAX_TIMING_RULE }),
    /** Fractional index for manual ordering. */
    sort: text().notNull(),
    createdBy: text()
      .notNull()
      .references(() => user.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    completedAt: timestamp({ withTimezone: true }),
    search: tsvector().generatedAlwaysAs(
      sql`setweight(to_tsvector('german'::regconfig, coalesce(title, '')), 'A') || setweight(to_tsvector('german'::regconfig, coalesce(description, '')), 'B')`,
    ),
  },
  (t) => [
    unique().on(t.projectId, t.number),
    unique().on(t.id, t.workspaceId),
    unique().on(t.id, t.projectId),
    foreignKey({
      columns: [t.projectId, t.workspaceId],
      foreignColumns: [project.id, project.workspaceId],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.statusId, t.projectId],
      foreignColumns: [status.id, status.projectId],
    }),
    // ON DELETE SET NULL (list_id) is set in migration 0027: a deleted list leaves its tasks in the space.
    foreignKey({ columns: [t.listId, t.projectId], foreignColumns: [taskList.id, taskList.projectId] }),
    index().on(t.listId),
    foreignKey({ columns: [t.timingAnchorId, t.projectId], foreignColumns: [t.id, t.projectId] }),
    index().on(t.timingAnchorId),
    check("ticket_timing_not_self", sql`${t.timingAnchorId} IS NULL OR ${t.timingAnchorId} <> ${t.id}`),
    check("ticket_priority_range", sql`${t.priority} BETWEEN 0 AND 4`),
    check("ticket_title_not_blank", sql`btrim(${t.title}) <> ''`),
    index().on(t.workspaceId, t.projectId, t.statusId),
    index().on(t.assigneeId, t.dueAt),
    index().on(t.parentId),
    check("ticket_parent_not_self", sql`${t.parentId} IS NULL OR ${t.parentId} <> ${t.id}`),
    // Format only: the ClickUp sync may clear the date without knowing the time (the UI ignores a time without date).
    check("ticket_due_time", sql`${t.dueTime} IS NULL OR ${t.dueTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`),
    check("ticket_start_not_after_due", sql`${t.startAt} IS NULL OR ${t.dueAt} IS NULL OR ${t.startAt} <= ${t.dueAt}`),
    index("ticket_search_idx").using("gin", t.search),
  ],
);

/** Ticket and label must belong to the same workspace (enforced by both composite FKs). */
export const ticketLabel = pgTable(
  "ticket_label",
  {
    ticketId: uuid().notNull(),
    labelId: uuid().notNull(),
    workspaceId: uuid().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.ticketId, t.labelId] }),
    foreignKey({
      columns: [t.ticketId, t.workspaceId],
      foreignColumns: [ticket.id, ticket.workspaceId],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.labelId, t.workspaceId],
      foreignColumns: [label.id, label.workspaceId],
    }).onDelete("cascade"),
    index().on(t.labelId),
  ],
);

/**
 * Further people on a ticket besides ticket.assignee_id (ADR 009). Never the main assignee
 * itself (the queries keep that apart); at most MAX_EXTRA_ASSIGNEES per ticket (trigger, 0020).
 */
/**
 * "Hinzufügen zu" (Sprint 12, like ClickUp's tasks in multiple lists): a task shows in further lists of
 * its space besides its own (ticket.list_id). Same space by the composite keys; gone with the task or list.
 */
export const ticketListLink = pgTable(
  "ticket_list_link",
  {
    ticketId: uuid().notNull(),
    listId: uuid().notNull(),
    projectId: uuid().notNull(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.ticketId, t.listId] }),
    foreignKey({ columns: [t.ticketId, t.projectId], foreignColumns: [ticket.id, ticket.projectId] }).onDelete("cascade"),
    foreignKey({ columns: [t.listId, t.projectId], foreignColumns: [taskList.id, taskList.projectId] }).onDelete("cascade"),
    index().on(t.listId),
  ],
);

export const ticketAssignee = pgTable(
  "ticket_assignee",
  {
    ticketId: uuid().notNull(),
    workspaceId: uuid().notNull(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.ticketId, t.userId] }),
    foreignKey({
      columns: [t.ticketId, t.workspaceId],
      foreignColumns: [ticket.id, ticket.workspaceId],
    }).onDelete("cascade"),
    index().on(t.userId),
  ],
);

/**
 * "Verantwortlich" (ADR 024): the creator (ticket.created_by) always counts and cannot be removed;
 * these are the further responsible people. Never the creator, at most MAX_EXTRA_RESPONSIBLES per
 * ticket (trigger, 0045).
 */
export const ticketResponsible = pgTable(
  "ticket_responsible",
  {
    ticketId: uuid().notNull(),
    workspaceId: uuid().notNull(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.ticketId, t.userId] }),
    foreignKey({ columns: [t.ticketId, t.workspaceId], foreignColumns: [ticket.id, ticket.workspaceId] }).onDelete("cascade"),
    index().on(t.userId),
  ],
);

/**
 * Person groups (ADR 024), like ClickUp's user groups ("Grafik"): a name and members of the
 * workspace. A task can be assigned to groups; every member sees it under "Meine Aufgaben".
 * At most MAX_GROUPS_PER_WORKSPACE (trigger, 0045); names unique ignoring case.
 */
export const userGroup = pgTable(
  "user_group",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: varchar({ length: 50 }).notNull(),
    color: varchar({ length: 7 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("user_group_workspace_name_ci").on(t.workspaceId, sql`lower(${t.name})`), unique().on(t.id, t.workspaceId)],
);

export const userGroupMember = pgTable(
  "user_group_member",
  {
    groupId: uuid().notNull(),
    workspaceId: uuid().notNull(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.groupId, t.userId] }),
    foreignKey({ columns: [t.groupId, t.workspaceId], foreignColumns: [userGroup.id, userGroup.workspaceId] }).onDelete("cascade"),
    index().on(t.userId),
  ],
);

/** Groups a task is assigned to (ADR 024); at most MAX_GROUPS_PER_TICKET (trigger, 0045). */
export const ticketGroupAssignee = pgTable(
  "ticket_group_assignee",
  {
    ticketId: uuid().notNull(),
    workspaceId: uuid().notNull(),
    groupId: uuid().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.ticketId, t.groupId] }),
    foreignKey({ columns: [t.ticketId, t.workspaceId], foreignColumns: [ticket.id, ticket.workspaceId] }).onDelete("cascade"),
    foreignKey({ columns: [t.groupId, t.workspaceId], foreignColumns: [userGroup.id, userGroup.workspaceId] }).onDelete("cascade"),
    index().on(t.groupId),
  ],
);

// ---------------------------------------------------------------------------
// Custom fields (ADR 017) – "Benutzerdefinierte Felder" as in ClickUp
// ---------------------------------------------------------------------------

export const customFieldType = pgEnum("custom_field_type", ["text", "number", "date", "checkbox", "url", "select", "multi_select", "people"]);

/** A field of the workspace; names unique ignoring case. Options: [{ id, name, color }] (select types). */
export const customField = pgTable(
  "custom_field",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: varchar({ length: 100 }).notNull(),
    type: customFieldType().notNull(),
    options: jsonb().notNull().default([]),
    /** Number fields: { unit?, decimals? }. */
    config: jsonb().notNull().default({}),
    /** true: valid in every space; false: only in the spaces of custom_field_space. */
    allSpaces: boolean().notNull().default(true),
    sort: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("custom_field_workspace_name_ci").on(t.workspaceId, sql`lower(${t.name})`),
    unique().on(t.id, t.workspaceId),
    check("custom_field_options_array", sql`jsonb_typeof(${t.options}) = 'array'`),
  ],
);

/** Spaces (projects) a field is limited to when custom_field.all_spaces is false. */
export const customFieldSpace = pgTable(
  "custom_field_space",
  {
    fieldId: uuid().notNull(),
    projectId: uuid().notNull(),
    workspaceId: uuid().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.fieldId, t.projectId] }),
    foreignKey({ columns: [t.fieldId, t.workspaceId], foreignColumns: [customField.id, customField.workspaceId] }).onDelete("cascade"),
    foreignKey({ columns: [t.projectId, t.workspaceId], foreignColumns: [project.id, project.workspaceId] }).onDelete("cascade"),
    index().on(t.projectId),
  ],
);

/** One value per ticket and field; no row = empty. Shape per type: src/lib/custom-fields.ts. */
export const ticketFieldValue = pgTable(
  "ticket_field_value",
  {
    ticketId: uuid().notNull(),
    fieldId: uuid().notNull(),
    workspaceId: uuid().notNull(),
    value: jsonb().notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.ticketId, t.fieldId] }),
    foreignKey({ columns: [t.ticketId, t.workspaceId], foreignColumns: [ticket.id, ticket.workspaceId] }).onDelete("cascade"),
    foreignKey({ columns: [t.fieldId, t.workspaceId], foreignColumns: [customField.id, customField.workspaceId] }).onDelete("cascade"),
    index().on(t.fieldId),
  ],
);

export const subtask = pgTable(
  "subtask",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid().notNull(),
    ticketId: uuid().notNull(),
    title: varchar({ length: MAX_TITLE }).notNull(),
    done: boolean().notNull().default(false),
    assigneeId: text().references(() => user.id, { onDelete: "set null" }),
    dueAt: timestamp({ withTimezone: true }),
    sort: text().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.ticketId, t.workspaceId],
      foreignColumns: [ticket.id, ticket.workspaceId],
    }).onDelete("cascade"),
    index().on(t.ticketId),
  ],
);

export const attachment = pgTable(
  "attachment",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid().notNull(),
    ticketId: uuid().notNull(),
    /** Stable public id for URLs; also the file name in the file store (ADR 012). */
    key: text().notNull().unique(),
    fileName: varchar({ length: 255 }).notNull(),
    /**
     * Old small images kept in Postgres (ADR 002, ≤ MAX_ATTACHMENT_BYTES). New uploads: null, the
     * bytes are in the file store (src/lib/file-store.ts). Never selected in list queries.
     */
    data: bytea(),
    /** Content-Type to serve – from the file's bytes (images) or its extension (src/lib/file-types.ts). */
    mime: varchar({ length: 255 }).notNull(),
    bytes: integer().notNull(),
    /** Pixel size of previewable images, null for other files. */
    width: integer(),
    height: integer(),
    uploadedBy: text()
      .notNull()
      .references(() => user.id),
    /** Sent with this comment (Sprint 11e); the file stays with the task when the comment goes. */
    commentId: uuid().references(() => comment.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      columns: [t.ticketId, t.workspaceId],
      foreignColumns: [ticket.id, ticket.workspaceId],
    }).onDelete("cascade"),
    check("attachment_bytes_limit", sql`${t.bytes} > 0 AND ${t.bytes} <= ${sql.raw(String(MAX_FILE_BYTES))}`),
    check("attachment_db_bytes_limit", sql`${t.data} IS NULL OR ${t.bytes} <= ${sql.raw(String(MAX_ATTACHMENT_BYTES))}`),
    index().on(t.ticketId),
    index().on(t.commentId),
  ],
);

export const comment = pgTable(
  "comment",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid().notNull(),
    ticketId: uuid().notNull(),
    authorId: text()
      .notNull()
      .references(() => user.id),
    body: varchar({ length: MAX_COMMENT }).notNull(),
    /** Reply to this comment (Sprint 11e); one level deep – replies to a reply go to its parent. */
    parentId: uuid(),
    createdAt: createdAt(),
    editedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    foreignKey({
      columns: [t.ticketId, t.workspaceId],
      foreignColumns: [ticket.id, ticket.workspaceId],
    }).onDelete("cascade"),
    // Same task: the parent is (id, ticket_id) of a comment on this task.
    unique().on(t.id, t.ticketId),
    foreignKey({ columns: [t.parentId, t.ticketId], foreignColumns: [t.id, t.ticketId] }).onDelete("cascade"),
    index().on(t.ticketId, t.createdAt),
    index().on(t.parentId),
  ],
);

/** Emoji reactions on comments (Sprint 11e): one per person and emoji, from a fixed set. */
export const commentReaction = pgTable(
  "comment_reaction",
  {
    commentId: uuid()
      .notNull()
      .references(() => comment.id, { onDelete: "cascade" }),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    emoji: varchar({ length: 16 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.commentId, t.userId, t.emoji] }),
    check("comment_reaction_emoji", sql`${t.emoji} in (${oneOf(REACTIONS)})`),
  ],
);

export const activityVia = pgEnum("activity_via", ["web", "mcp", "api"]);

export const activity = pgTable(
  "activity",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    // Change log (ADR 019): entries outlive their task – SET NULL instead of cascade.
    ticketId: uuid().references(() => ticket.id, { onDelete: "set null" }),
    actorId: text().references(() => user.id, { onDelete: "set null" }),
    /** Snapshot of the person's name (still shown after the account is gone). Filled by trigger. */
    actorName: varchar({ length: 200 }),
    /** What changed: "task" (ticket_id set) or space, status, group, folder, list, field, tag, member. */
    entity: varchar({ length: 20 }).notNull().default("task"),
    /** Space the change belongs to (no FK: the log outlives the space). Tasks: filled by trigger. */
    projectId: uuid(),
    /** Readable snapshot of what changed, e.g. "MKT-12 · Banner gestalten" or a space name. */
    subject: varchar({ length: 600 }),
    type: varchar({ length: 50 }).notNull(),
    payload: jsonb().notNull().default({}),
    via: activityVia().notNull().default("web"),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.ticketId, t.createdAt), index().on(t.workspaceId, t.createdAt), index().on(t.workspaceId, t.projectId, t.createdAt)],
);

// ---------------------------------------------------------------------------
// Per-user data
// ---------------------------------------------------------------------------

export const notification = pgTable(
  "notification",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    ticketId: uuid().references(() => ticket.id, { onDelete: "cascade" }),
    /** Who caused it (null for system events like "due tomorrow"). */
    actorId: text().references(() => user.id, { onDelete: "set null" }),
    type: varchar({ length: 50 }).notNull(),
    payload: jsonb().notNull().default({}),
    readAt: timestamp({ withTimezone: true }),
    /** Sent in an "instant" e-mail (ADR 015) – never twice. */
    emailedAt: timestamp({ withTimezone: true }),
    /** "Später erinnern" (Sprint 11e): hidden until then, back as unread. */
    snoozedUntil: timestamp({ withTimezone: true }),
    /** "Löschen" in the inbox: moved to the tab "Gelöscht", can come back. */
    clearedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.workspaceId, t.readAt)],
);

export const savedView = pgTable(
  "saved_view",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    projectId: uuid().references(() => project.id, { onDelete: "cascade" }),
    name: varchar({ length: 100 }).notNull(),
    filters: jsonb().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.workspaceId)],
);

export const theme = pgEnum("theme", ["system", "light", "dark"]);

/** UI preferences per user and workspace (favorites and folders are workspace-specific). */
export const userPref = pgTable(
  "user_pref",
  {
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    sidebarCollapsed: boolean().notNull().default(false),
    expandedFolders: jsonb().$type<string[]>().notNull().default([]),
    favorites: jsonb().$type<string[]>().notNull().default([]),
    theme: theme().notNull().default("system"),
    confetti: boolean().notNull().default(true),
    /** E-mails about notifications (ADR 015): "instant" (a few minutes later), "daily" (digest, default), "off". */
    emailNotifications: text().notNull().default("daily"),
    /** Browser notifications while PPM is open in a tab (the browser asks for permission once). */
    desktopNotifications: boolean().notNull().default(false),
    /** Daily quiet time "HH:MM"–"HH:MM" in the person's timezone (may wrap past midnight); null = none. */
    quietStart: varchar({ length: 5 }),
    quietEnd: varchar({ length: 5 }),
    /** Berlin date of the last digest sent – makes the daily job idempotent. */
    lastDigestOn: varchar({ length: 10 }),
    /** Start view chosen in the onboarding wizard; project links open it. */
    defaultView: text().notNull().default("list"),
    /** Next onboarding step (docs/ONBOARDING.md §2.1 numbering) – the wizard resumes here. */
    onboardingStep: smallint(),
    /** List columns the person switched off (docs/ONBOARDING.md §4), e.g. ["due", "comments"]. */
    hiddenColumns: jsonb().$type<string[]>().notNull().default(["key"]),
    /** How a ticket opens: big window (default) or docked panel (src/lib/ticket-view.ts). */
    ticketView: text().notNull().default(DEFAULT_TICKET_VIEW),
    /** Width of the docked panel in px; null = default. */
    ticketPanelWidth: smallint(),
    /** Width of the right column (comments …) in the big task window in px; null = default. */
    ticketSideWidth: smallint(),
    /** Width of the sidebar in px (src/lib/sidebar-width.ts); null = default. */
    sidebarWidth: smallint(),
    /** Own colors (ADR 014); null = the workspace default. Light/dark mode is per device (cookie). */
    themeColors: jsonb().$type<ThemeColors>(),
    /** Notification types the person switched off (src/lib/notification-prefs.ts); a trigger drops them on insert. */
    mutedNotifications: jsonb().$type<string[]>().notNull().default([]),
    /** List columns: order, widths and field columns per space (src/lib/list-layout.ts, Sprint 11c). */
    listLayout: jsonb().$type<ListLayout>().notNull().default({ order: [], widths: {}, fields: {}, views: {}, calcs: [] }),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.workspaceId] }),
    check("user_pref_ticket_view", sql`${t.ticketView} in (${oneOf(TICKET_VIEWS)})`),
    check("user_pref_email_notifications", sql`${t.emailNotifications} in (${oneOf(EMAIL_MODES)})`),
    check("user_pref_quiet_time", sql`(${t.quietStart} IS NULL) = (${t.quietEnd} IS NULL) AND (${t.quietStart} IS NULL OR (${t.quietStart} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND ${t.quietEnd} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'))`),
    check("user_pref_ticket_panel_width", sql`${t.ticketPanelWidth} is null or ${t.ticketPanelWidth} between ${sql.raw(String(PANEL_MIN))} and ${sql.raw(String(PANEL_MAX))}`),
    check("user_pref_ticket_side_width", sql`${t.ticketSideWidth} is null or ${t.ticketSideWidth} between ${sql.raw(String(SIDE_MIN))} and ${sql.raw(String(SIDE_MAX))}`),
    check("user_pref_sidebar_width", sql`${t.sidebarWidth} is null or ${t.sidebarWidth} between ${sql.raw(String(SIDEBAR_MIN))} and ${sql.raw(String(SIDEBAR_MAX))}`),
    check("user_pref_default_view", sql`${t.defaultView} in (${oneOf(VIEWS)})`),
    check("user_pref_onboarding_step", sql`${t.onboardingStep} is null or ${t.onboardingStep} between 1 and 6`),
  ],
);

/**
 * Answers to "Zwei kurze Fragen" (onboarding step 5) – optional, first-party, evaluated only in
 * aggregate. Hangs on the workspace: deleting the workspace deletes the answers (GDPR).
 */
export const onboardingAnswer = pgTable(
  "onboarding_answer",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    previousTools: text().array().notNull().default(sql`'{}'::text[]`),
    source: text(),
    sourceOther: varchar({ length: MAX_SOURCE_OTHER }),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.workspaceId, t.userId),
    check("onboarding_answer_tools", sql`cardinality(${t.previousTools}) <= ${sql.raw(String(PREVIOUS_TOOLS.length))} and ${t.previousTools} <@ array[${oneOf(PREVIOUS_TOOLS)}]::text[]`),
    check("onboarding_answer_source", sql`${t.source} is null or ${t.source} in (${oneOf(SOURCES)})`),
    check("onboarding_answer_source_other", sql`${t.sourceOther} is null or ${t.source} = 'other'`),
  ],
);

export const apiToken = pgTable(
  "api_token",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: varchar({ length: 100 }).notNull(),
    tokenHash: text().notNull(),
    lastUsedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    revokedAt: timestamp({ withTimezone: true }),
    /** Chosen by the user when creating the token; null = no expiry. */
    expiresAt: timestamp({ withTimezone: true }),
  },
  (t) => [uniqueIndex().on(t.tokenHash), index().on(t.userId, t.workspaceId)],
);

// ---------------------------------------------------------------------------
// OAuth 2.1 provider (@better-auth/oauth-provider) – lets claude.ai connectors sign in.
// Tables as generated by the Better Auth CLI (model names must stay as they are).
// Access tokens are opaque and stored as sha256 hashes (src/lib/auth.ts → storeTokens).
// ---------------------------------------------------------------------------

const ts = () => timestamp({ withTimezone: true });

export const oauthClient = pgTable(
  "oauth_client",
  {
    id: text().primaryKey(),
    clientId: text().notNull().unique(),
    clientSecret: text(),
    clientDiscoveryId: text(),
    disabled: boolean().default(false),
    skipConsent: boolean(),
    enableEndSession: boolean(),
    subjectType: text(),
    scopes: text().array(),
    clientCredentialsScopes: text().array().default(sql`'{}'::text[]`),
    userId: text().references(() => user.id, { onDelete: "cascade" }),
    createdAt: ts(),
    updatedAt: ts(),
    name: text(),
    uri: text(),
    icon: text(),
    contacts: text().array(),
    tos: text(),
    policy: text(),
    softwareId: text(),
    softwareVersion: text(),
    softwareStatement: text(),
    redirectUris: text().array().notNull(),
    postLogoutRedirectUris: text().array(),
    backchannelLogoutUri: text(),
    backchannelLogoutSessionRequired: boolean(),
    tokenEndpointAuthMethod: text(),
    applicationType: text(),
    jwks: text(),
    jwksUri: text(),
    grantTypes: text().array(),
    responseTypes: text().array(),
    requirePKCE: boolean("require_pkce"),
    dpopBoundAccessTokens: boolean().default(false),
    referenceId: text(),
    metadata: jsonb(),
  },
  (t) => [index().on(t.userId)],
);

export const oauthResource = pgTable("oauth_resource", {
  id: text().primaryKey(),
  identifier: text().notNull().unique(),
  name: text().notNull(),
  accessTokenTtl: integer(),
  refreshTokenTtl: integer(),
  signingAlgorithm: text(),
  signingKeyId: text(),
  allowedScopes: text().array(),
  customClaims: jsonb(),
  dpopBoundAccessTokensRequired: boolean().default(false),
  disabled: boolean().default(false),
  createdAt: ts(),
  updatedAt: ts(),
  policyVersion: integer().default(1),
  metadata: jsonb(),
});

export const oauthClientResource = pgTable(
  "oauth_client_resource",
  {
    id: text().primaryKey(),
    clientId: text()
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    resourceId: text()
      .notNull()
      .references(() => oauthResource.identifier, { onDelete: "cascade" }),
    metadata: jsonb(),
    createdAt: ts(),
  },
  (t) => [index().on(t.clientId), index().on(t.resourceId), uniqueIndex().on(t.clientId, t.resourceId)],
);

export const oauthRefreshToken = pgTable(
  "oauth_refresh_token",
  {
    id: text().primaryKey(),
    token: text().notNull().unique(),
    clientId: text()
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text().references(() => session.id, { onDelete: "set null" }),
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    referenceId: text(),
    authorizationCodeId: text(),
    resources: text().array(),
    requestedUserInfoClaims: text().array(),
    expiresAt: ts(),
    createdAt: ts(),
    revoked: ts(),
    rotatedAt: ts(),
    rotationReplayResponse: text(),
    rotationReplayExpiresAt: ts(),
    authTime: ts(),
    confirmation: jsonb(),
    scopes: text().array().notNull(),
  },
  (t) => [index().on(t.clientId), index().on(t.sessionId), index().on(t.userId), index().on(t.authorizationCodeId)],
);

export const oauthAccessToken = pgTable(
  "oauth_access_token",
  {
    id: text().primaryKey(),
    token: text().unique(),
    clientId: text()
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    sessionId: text().references(() => session.id, { onDelete: "set null" }),
    userId: text().references(() => user.id, { onDelete: "cascade" }),
    referenceId: text(),
    authorizationCodeId: text(),
    resources: text().array(),
    requestedUserInfoClaims: text().array(),
    refreshId: text().references(() => oauthRefreshToken.id, { onDelete: "cascade" }),
    expiresAt: ts(),
    createdAt: ts(),
    revoked: ts(),
    confirmation: jsonb(),
    scopes: text().array().notNull(),
  },
  (t) => [index().on(t.clientId), index().on(t.sessionId), index().on(t.userId), index().on(t.authorizationCodeId), index().on(t.refreshId)],
);

export const oauthConsent = pgTable(
  "oauth_consent",
  {
    id: text().primaryKey(),
    clientId: text()
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    userId: text().references(() => user.id, { onDelete: "cascade" }),
    referenceId: text(),
    resources: text().array(),
    requestedUserInfoClaims: text().array(),
    scopes: text().array().notNull(),
    createdAt: ts(),
    updatedAt: ts(),
  },
  (t) => [index().on(t.clientId), index().on(t.userId)],
);

export const oauthClientAssertion = pgTable("oauth_client_assertion", {
  id: text().primaryKey(),
  expiresAt: ts().notNull(),
});

/** Which workspace an OAuth client (e.g. Claude) acts in for a person – chosen on the consent page. */
export const oauthWorkspace = pgTable(
  "oauth_workspace",
  {
    userId: text()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: text()
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: "cascade" }),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.clientId] }), index().on(t.workspaceId)],
);

// ---------------------------------------------------------------------------
// Integrations (ADR 008): connections to other tools, read-only sync into tickets.
// ---------------------------------------------------------------------------

/**
 * One connection of a workspace to a provider (at most one per provider). `credentials` is the
 * sealed token (src/lib/integrations/crypto.ts, AAD `integration.credentials:<id>`) – never
 * selected for the UI. `config` holds the choices of the setup wizard (account, spaces/lists,
 * project mode, token hint). `lockedUntil` is the lease of the running sync (one worker at a time).
 */
export const integration = pgTable(
  "integration",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    provider: varchar({ length: 30 }).notNull(),
    credentials: text().notNull(),
    config: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    status: varchar({ length: 20 }).notNull().default("setup"),
    /** Short, content-free reason of the last hard failure (shown to admins). */
    lastError: varchar({ length: 500 }),
    lastSyncAt: timestamp({ withTimezone: true }),
    /** Set by "Jetzt abgleichen"; the poller picks it up even before the interval is over. */
    syncRequestedAt: timestamp({ withTimezone: true }),
    lockedUntil: timestamp({ withTimezone: true }),
    /**
     * Sealed JSON `{ id, secret }` of the provider webhook (same crypto as `credentials`, AAD
     * `integration.webhook:<id>`); null without a webhook. Never selected for the UI.
     */
    webhook: text(),
    /** WEBHOOK_STATUSES or null (no webhook: polling every 5 minutes). */
    webhookStatus: varchar({ length: 20 }),
    /** Last signed event that arrived (shown as "letztes Ereignis"). */
    webhookEventAt: timestamp({ withTimezone: true }),
    /** Last registration attempt or health check (retries are spaced by this). */
    webhookCheckedAt: timestamp({ withTimezone: true }),
    createdBy: text().references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique().on(t.workspaceId, t.provider),
    unique().on(t.id, t.workspaceId),
    check("integration_provider", sql`${t.provider} in (${oneOf(INTEGRATION_PROVIDERS)})`),
    check("integration_status", sql`${t.status} in (${oneOf(INTEGRATION_STATUSES)})`),
    check("integration_webhook_status", sql`${t.webhookStatus} in (${oneOf(WEBHOOK_STATUSES)})`),
  ],
);

/**
 * Queue of webhook events not yet processed: one row per task and kind (a second event for the
 * same task only refreshes `receivedAt` – the task is read fresh anyway). Processed under the
 * integration's lease, never next to a poll; rows go when their task is through.
 */
export const integrationEvent = pgTable(
  "integration_event",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid().notNull(),
    integrationId: uuid().notNull(),
    externalId: varchar({ length: 100 }).notNull(),
    kind: varchar({ length: 20 }).notNull(),
    receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.integrationId, t.externalId, t.kind),
    foreignKey({
      columns: [t.integrationId, t.workspaceId],
      foreignColumns: [integration.id, integration.workspaceId],
    }).onDelete("cascade"),
    index().on(t.integrationId, t.receivedAt),
    check("integration_event_kind", sql`${t.kind} in (${oneOf(WEBHOOK_EVENT_KINDS)})`),
  ],
);

/**
 * External id ↔ local row. Makes the sync idempotent (unique per integration, type and external
 * id) and carries what the delta needs: the external change date and, for tasks, the external
 * parent (the hierarchy is linked after all tasks of a run are in). `localId` has no FK on purpose
 * (project, ticket or comment); a ticket deleted by hand stays deleted.
 */
export const externalRef = pgTable(
  "external_ref",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid().notNull(),
    integrationId: uuid().notNull(),
    entityType: varchar({ length: 20 }).notNull(),
    externalId: varchar({ length: 100 }).notNull(),
    localId: uuid().notNull(),
    externalParentId: varchar({ length: 100 }),
    /** Task the source's "Timing" relation points to (ADR 022); linked after each run like parents. */
    externalAnchorId: varchar({ length: 100 }),
    externalUpdatedAt: timestamp({ withTimezone: true }),
    /** Link to the item in the other tool ("Quelle: ClickUp"). */
    url: varchar({ length: 500 }),
    /** Second-phase work outstanding (comments of a task). */
    pendingDetail: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.integrationId, t.entityType, t.externalId),
    foreignKey({
      columns: [t.integrationId, t.workspaceId],
      foreignColumns: [integration.id, integration.workspaceId],
    }).onDelete("cascade"),
    index().on(t.workspaceId, t.localId),
    index("external_ref_pending_idx").on(t.integrationId).where(sql`${t.pendingDetail}`),
    check("external_ref_entity_type", sql`${t.entityType} in (${oneOf(EXTERNAL_ENTITY_TYPES)})`),
  ],
);

/** Confirmed value mapping per integration: status name → local status, person → member, priority → 0–4. */
export const fieldMapping = pgTable(
  "field_mapping",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid().notNull(),
    integrationId: uuid().notNull(),
    kind: varchar({ length: 20 }).notNull(),
    externalValue: varchar({ length: 200 }).notNull(),
    /** Status: default status name or "own"; user: member id or "" (unassigned); priority: "0"–"4". */
    localValue: varchar({ length: 200 }).notNull(),
    /** Display data for the mapping step (name, e-mail, color, suggested category). */
    meta: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [
    unique().on(t.integrationId, t.kind, t.externalValue),
    foreignKey({
      columns: [t.integrationId, t.workspaceId],
      foreignColumns: [integration.id, integration.workspaceId],
    }).onDelete("cascade"),
    check("field_mapping_kind", sql`${t.kind} in (${oneOf(FIELD_MAPPING_KINDS)})`),
  ],
);

/** Protocol of sync runs; an unfinished run is resumed from `cursor` after a crash or restart. */
export const syncRun = pgTable(
  "sync_run",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid().notNull(),
    integrationId: uuid().notNull(),
    trigger: varchar({ length: 20 }).notNull(),
    startedAt: createdAt(),
    finishedAt: timestamp({ withTimezone: true }),
    counts: jsonb().$type<Record<string, number>>().notNull().default({}),
    cursor: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    error: varchar({ length: 500 }),
  },
  (t) => [
    foreignKey({
      columns: [t.integrationId, t.workspaceId],
      foreignColumns: [integration.id, integration.workspaceId],
    }).onDelete("cascade"),
    index().on(t.integrationId, t.startedAt),
    check("sync_run_trigger", sql`${t.trigger} in (${oneOf(SYNC_TRIGGERS)})`),
  ],
);

/**
 * An uploaded export file waiting for its background import (ClickUp CSV, up to 50 MB). Kept in
 * Postgres like attachments (ADR 002, no file volume): the run re-reads it after a restart and
 * deletes the row when it is through; leftovers are removed after IMPORT_UPLOAD_TTL_MS. One
 * upload without a run per workspace: a new preview replaces the previous one.
 */
export const importUpload = pgTable(
  "import_upload",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    source: varchar({ length: 20 }).notNull(),
    fileName: varchar({ length: 255 }).notNull(),
    /** The decoded file (text compresses well in TOAST). Never selected in list queries. */
    content: text().notNull(),
    bytes: integer().notNull(),
    /** Tasks the preview counted – the total for the progress bar. */
    tasks: integer().notNull().default(0),
    /** The sync_run that imports it (set on start). */
    runId: uuid(),
    createdBy: text().references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.workspaceId, t.createdAt)],
);

/**
 * Cookieless page statistics (Sprint 9): views per day, normalized path and referring site.
 * No IP, no user, no workspace names – app paths are stored as patterns like /[workspace]/p/[key].
 */
export const pageViewDaily = pgTable(
  "page_view_daily",
  {
    day: text().notNull(),
    path: varchar({ length: 100 }).notNull(),
    /** Host of an external referrer, "" for direct/internal. */
    referrer: varchar({ length: 253 }).notNull().default(""),
    count: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.path, t.referrer] })],
);
