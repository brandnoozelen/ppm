import { z } from "zod";
import { FIELD_TYPES } from "@/lib/custom-fields";
import { MAX_CUSTOM_FIELD_NAME, MAX_CUSTOM_FIELD_OPTIONS } from "@/lib/limits";

const nameSchema = z.string().trim().min(1, "Bitte einen Namen eingeben.").max(MAX_CUSTOM_FIELD_NAME, `Höchstens ${MAX_CUSTOM_FIELD_NAME} Zeichen.`);
const optionSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(MAX_CUSTOM_FIELD_NAME, `Höchstens ${MAX_CUSTOM_FIELD_NAME} Zeichen.`),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Ungültige Farbe.").optional(),
});
const configSchema = z.object({ unit: z.string().trim().max(20).optional(), decimals: z.number().int().min(0).max(6).optional() });
const spacesSchema = z.array(z.uuid()).max(500).nullable();

export const createFieldSchema = z.object({
  workspaceId: z.uuid(),
  name: nameSchema,
  type: z.enum(FIELD_TYPES),
  options: z.array(optionSchema).max(MAX_CUSTOM_FIELD_OPTIONS).optional(),
  config: configSchema.optional(),
  spaceIds: spacesSchema,
});

export const updateFieldSchema = z.object({
  workspaceId: z.uuid(),
  fieldId: z.uuid(),
  name: nameSchema.optional(),
  options: z.array(optionSchema).max(MAX_CUSTOM_FIELD_OPTIONS).optional(),
  config: configSchema.optional(),
  spaceIds: spacesSchema.optional(),
});

/** Values in a ticket patch: field id → raw value (checked per field type on the server), null clears. */
export const fieldValuesSchema = z.record(z.uuid(), z.unknown()).refine((v) => Object.keys(v).length <= 100, "Zu viele Felder auf einmal.");
