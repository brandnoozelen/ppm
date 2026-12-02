import { z } from "zod";
import { MAX_DESCRIPTION, MAX_EXTRA_ASSIGNEES, MAX_EXTRA_RESPONSIBLES, MAX_GROUP_NAME, MAX_GROUPS_PER_TICKET, MAX_LABEL_NAME, MAX_TITLE, MAX_USERS_PER_WORKSPACE } from "@/lib/limits";
import { MAX_TIMING_RULE } from "@/lib/timing";
import { TICKET_TYPES } from "@/lib/ticket-hierarchy";
import { fieldValuesSchema } from "@/lib/validation/fields";

export const PRIORITY_VALUES = [0, 1, 2, 3, 4] as const; // none, low, medium, high, urgent

export const ticketTitleSchema = z
  .string()
  .trim()
  .min(1, "Bitte einen Titel eingeben.")
  .max(MAX_TITLE, `Höchstens ${MAX_TITLE} Zeichen.`);

export const ticketDescriptionSchema = z
  .string()
  .max(MAX_DESCRIPTION, `Höchstens ${MAX_DESCRIPTION} Zeichen.`)
  .transform((s) => (s.trim() === "" ? null : s));

/** Date-only due date "YYYY-MM-DD" (stored as UTC midnight) or null. */
export const dueDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Ungültiges Datum.")
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), "Ungültiges Datum.")
  .nullable();

/** Further people besides the main assignee (user ids, unique). */
export const extraAssigneesSchema = z
  .array(z.string().min(1).max(100))
  .max(MAX_EXTRA_ASSIGNEES, `Höchstens ${MAX_EXTRA_ASSIGNEES} weitere Personen.`)
  .transform((ids) => [...new Set(ids)]);

/** "Verantwortlich" (ADR 024): further people besides the creator (user ids, unique). */
export const responsiblesSchema = z
  .array(z.string().min(1).max(100))
  .max(MAX_EXTRA_RESPONSIBLES, `Höchstens ${MAX_EXTRA_RESPONSIBLES} weitere Verantwortliche.`)
  .transform((ids) => [...new Set(ids)]);

/** Person groups on a task (ADR 024). */
export const groupIdsSchema = z
  .array(z.uuid())
  .max(MAX_GROUPS_PER_TICKET, `Höchstens ${MAX_GROUPS_PER_TICKET} Gruppen.`)
  .transform((ids) => [...new Set(ids)]);

export const prioritySchema = z.number().int().min(0).max(4);

export const ticketTypeSchema = z.enum(TICKET_TYPES);

export const createTicketSchema = z.object({
  workspaceId: z.uuid(),
  projectId: z.uuid(),
  title: ticketTitleSchema,
  statusId: z.uuid().optional(),
  priority: prioritySchema.optional(),
  assigneeId: z.string().min(1).max(100).nullable().optional(),
  extraAssigneeIds: extraAssigneesSchema.optional(),
  startDate: dueDateSchema.optional(),
  dueDate: dueDateSchema.optional(),
  type: ticketTypeSchema.optional(),
  /** Parent ticket in the same project (rules: src/lib/ticket-hierarchy.ts). */
  parentId: z.uuid().nullable().optional(),
  /** List in the same space (ADR 018); null = directly in the space. */
  listId: z.uuid().nullable().optional(),
});

/** Partial update; only present keys change. */
export const ticketPatchSchema = z
  .object({
    title: ticketTitleSchema,
    description: ticketDescriptionSchema,
    statusId: z.uuid(),
    priority: prioritySchema,
    assigneeId: z.string().min(1).max(100).nullable(),
    extraAssigneeIds: extraAssigneesSchema,
    /** "Verantwortlich" besides the creator (ADR 024). */
    responsibleIds: responsiblesSchema,
    /** Person groups (ADR 024). */
    groupIds: groupIdsSchema,
    startDate: dueDateSchema,
    dueDate: dueDateSchema,
    /** Time of day on the due date, "HH:MM" (Berlin); null = all day. */
    dueTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Ungültige Uhrzeit.").nullable(),
    labelIds: z.array(z.uuid()).max(20),
    type: ticketTypeSchema,
    parentId: z.uuid().nullable(),
    /** List in the same space (ADR 018); null = directly in the space. */
    listId: z.uuid().nullable(),
    /** Further lists of the space the task also shows in ("Hinzufügen zu", Sprint 12). */
    extraListIds: z.array(z.uuid()).max(50),
    /** Custom field values (ADR 017): field id → value, null clears; checked per type on the server. */
    fields: fieldValuesSchema,
    /** Timing (ADR 022): key date task in the same space (null = none) and the rule in words. */
    timingAnchorId: z.uuid().nullable(),
    timingRule: z
      .string()
      .max(MAX_TIMING_RULE, `Höchstens ${MAX_TIMING_RULE} Zeichen.`)
      .nullable()
      .transform((s) => (s?.replace(/\s+/g, " ").trim() || null)),
    /** Fractional sort key (board/list drag & drop). */
    sort: z.string().min(1).max(200).regex(/^[0-9A-Za-z]+$/),
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "Nichts zu ändern.");

export type TicketPatch = z.infer<typeof ticketPatchSchema>;

export const bulkPatchSchema = z
  .object({
    statusId: z.uuid(),
    priority: prioritySchema,
    assigneeId: z.string().min(1).max(100).nullable(),
    startDate: dueDateSchema,
    dueDate: dueDateSchema,
    /** Move to a list of the same space (ADR 018); null = directly in the space. */
    listId: z.uuid().nullable(),
    /** One custom field (ADR 017): field id → value, null clears. */
    fields: fieldValuesSchema.refine((f) => Object.keys(f).length === 1, "Genau ein Feld pro Sammel-Aktion."),
    /** Add or remove one tag, the other tags of each task stay. */
    addLabelId: z.uuid(),
    removeLabelId: z.uuid(),
    /** "Hinzufügen zu": one more list of the space (Sprint 12). */
    addListId: z.uuid(),
  })
  .partial()
  .refine((p) => Object.keys(p).length === 1, "Genau ein Feld pro Sammel-Aktion.");

export const labelSchema = z.object({
  name: z.string().trim().min(1, "Bitte einen Namen eingeben.").max(MAX_LABEL_NAME, `Höchstens ${MAX_LABEL_NAME} Zeichen.`),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
});

/** Person group (ADR 024): name, color and members (user ids). */
export const groupSchema = z.object({
  name: z.string().trim().min(1, "Bitte einen Namen eingeben.").max(MAX_GROUP_NAME, `Höchstens ${MAX_GROUP_NAME} Zeichen.`),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Ungültige Farbe."),
  memberIds: z.array(z.string().min(1).max(100)).max(MAX_USERS_PER_WORKSPACE),
});

/** Stored representation of a date-only due date. */
export function dueDateToTimestamp(date: string | null): Date | null {
  return date ? new Date(`${date}T00:00:00Z`) : null;
}

export function timestampToDueDate(ts: Date | string | null): string | null {
  if (!ts) return null;
  return (typeof ts === "string" ? new Date(ts) : ts).toISOString().slice(0, 10);
}
