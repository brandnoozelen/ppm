import { MAX_FOLDERS_PER_SPACE, MAX_LISTS_PER_SPACE } from "@/lib/limits";

// Dialogs and errors for folders and lists (ADR 018) – a separate area so the sidebar bundles only
// the few words it shows; the dialogs load on demand.
export default {
  folderName: "Name des Ordners",
  listName: "Name der Liste",
  confirmDeleteFolder: (name: string) => `Ordner „${name}“ löschen? Die Listen darin bleiben und liegen danach direkt im Space.`,
  confirmDeleteList: (name: string) => `Liste „${name}“ löschen? Die Aufgaben darin bleiben und liegen danach direkt im Space.`,
  errors: {
    not_found: "Das gibt es nicht mehr.",
    too_many_folders: `Höchstens ${MAX_FOLDERS_PER_SPACE} Ordner pro Space.`,
    too_many_lists: `Höchstens ${MAX_LISTS_PER_SPACE} Listen pro Space.`,
    invalid_name: "Bitte einen Namen eingeben.",
    invalid_folder: "Diesen Ordner gibt es in diesem Space nicht.",
  },
} as const;
