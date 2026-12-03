import { MAX_ATTACHMENTS_PER_TICKET, MAX_FILE_BYTES, MAX_SUBTASKS } from "@/lib/limits";

export default {
  errors: {
    not_found: "Das gibt es nicht (mehr).",
    max_subtasks: `Höchstens ${MAX_SUBTASKS} Punkte pro Checkliste.`,
    max_attachments: `Höchstens ${MAX_ATTACHMENTS_PER_TICKET} Anhänge pro Aufgabe.`,
    too_large: `Die Datei ist größer als ${MAX_FILE_BYTES / 1024 / 1024} MB.`,
    invalid_image: "Die Datei heißt wie ein Bild, ist aber keins.",
    type_not_allowed: "Dieser Dateityp ist nicht erlaubt (z. B. Programme und Skripte).",
    disk_full: "Der Speicher auf dem Server ist fast voll. Bitte dem Betreiber Bescheid geben.",
    forbidden: "Das darfst nur du bzw. ein Admin.",
    empty_comment: "Bitte einen Kommentar eingeben oder eine Datei anhängen.",
  },
} as const;
