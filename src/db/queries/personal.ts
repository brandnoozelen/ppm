import "server-only";
import { randomInt } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { project } from "@/db/schema";
import { createProjectWithDefaults } from "@/db/queries/projects";
import type { Locale } from "@/lib/i18n/locale";
import { PALETTE } from "@/lib/palette";

// "Persönliche Liste" (ADR 023): one private space per person and workspace, made on first visit.
// Only its owner sees it (src/db/queries/privacy.ts); it has no folders or lists and stays out of
// the sidebar tree, the dashboard, exports and the ClickUp-compatible API.

const KEY_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const randomKey = () => `P${Array.from({ length: 5 }, () => KEY_CHARS[randomInt(KEY_CHARS.length)]).join("")}`;

/** Key of the person's personal list, or null while none exists (sidebar link). */
export async function personalListKey(workspaceId: string, userId: string): Promise<string | null> {
  const [row] = await db.select({ key: project.key }).from(project).where(and(eq(project.workspaceId, workspaceId), eq(project.ownerUserId, userId))).limit(1);
  return row?.key ?? null;
}

/** Key of the person's personal list in this workspace, created when it does not exist yet. */
export async function ensurePersonalList(workspaceId: string, userId: string, name: string, locale: Locale = "de"): Promise<string> {
  const find = () => personalListKey(workspaceId, userId);
  const existing = await find();
  if (existing) return existing;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await db.transaction(async (tx) => {
        const { project: created } = await createProjectWithDefaults(tx, { workspaceId, name, key: randomKey(), color: PALETTE.slate, sort: "a0", ownerUserId: userId }, locale);
        return created.key;
      });
    } catch (e) {
      // Two tabs at once (unique per person) or a key someone already uses: look again, else new key.
      const again = await find();
      if (again) return again;
      if (attempt === 4) throw e;
    }
  }
  throw new Error("personal_list_failed");
}
