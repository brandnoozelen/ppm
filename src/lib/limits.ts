// Single source of truth for all product limits (CLAUDE.md, rule 2).
// Mirrored by DB constraints/triggers – change both together.

export const MAX_USERS_PER_WORKSPACE = 100;
/** From this many active users on, the owner sees a warning. */
export const USER_WARNING_THRESHOLD = 90;

export const MAX_TITLE = 500;
export const MAX_DESCRIPTION = 5000;
export const MAX_COMMENT = 5000;
export const MAX_FILE_NAME = 255;
/** Label names (workspace-wide, ADR 010); varchar(50) in the label table. */
export const MAX_LABEL_NAME = 50;

/**
 * Checklist items per ticket (table subtask). Raised from 5 to 100 on 2026-12-02 (Len): ClickUp
 * checklists are longer, and the items beyond the limit no longer fit into the description.
 */
export const MAX_SUBTASKS = 100;

/** "Verantwortlich" (ADR 024): further people besides the creator, who always counts. */
export const MAX_EXTRA_RESPONSIBLES = 9;
/** Person groups (ADR 024, like ClickUp's "Grafik"): per workspace, name length, groups per task. */
export const MAX_GROUPS_PER_WORKSPACE = 100;
export const MAX_GROUP_NAME = 50;
export const MAX_GROUPS_PER_TICKET = 5;

/**
 * Further people on a ticket besides the main assignee (table ticket_assignee, trigger in
 * migration 0020). ClickUp tasks carry up to 7 people; 9 + 1 leaves room. Set 2026-11-17.
 */
export const MAX_EXTRA_ASSIGNEES = 9;
/** Custom fields (ADR 017): per workspace, options per dropdown/labels field, name and text length. */
export const MAX_CUSTOM_FIELDS = 300;
export const MAX_CUSTOM_FIELD_OPTIONS = 300;
export const MAX_CUSTOM_FIELD_NAME = 100;
export const MAX_CUSTOM_FIELD_TEXT = 5000;
/**
 * Folders and lists inside a space (ADR 018, like ClickUp). The ClickUp workspace of 19.11.2026 had
 * 151 folders and 1,001 lists in 36 spaces; these leave room for the biggest space many times over.
 */
export const MAX_FOLDERS_PER_SPACE = 200;
export const MAX_LISTS_PER_SPACE = 500;
export const MAX_LIST_NAME = 100;
/**
 * "Ordner aus Vorlage" (ADR 022): tasks copied in one go. The box template of 20.11.2026 had 111
 * tasks; the copy runs in one transaction.
 */
export const MAX_TEMPLATE_TASKS = 1000;

/** Change log (ADR 019): entries older than this are deleted (decided 19.11.2026: 2 years). */
export const CHANGE_LOG_RETENTION_DAYS = 730;
/** Rows per page of the change log; the CSV export has its own cap. */
export const CHANGE_LOG_PAGE = 100;
export const CHANGE_LOG_EXPORT_MAX = 50_000;

/** Old in-database images (ADR 002) – still readable; new uploads go to the file store (ADR 012). */
export const MAX_ATTACHMENT_BYTES = 100 * 1024;
/** One uploaded file (ADR 012, set 2026-11-18 for the ClickUp move: PDFs, Office files, videos). */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Per ticket (trigger in migration 0023). ClickUp tasks at brandnooz carry up to 67. */
export const MAX_ATTACHMENTS_PER_TICKET = 100;
/** Profile picture (PNG/JPEG/WebP/GIF, checked by its bytes). */
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
/** Uploads stop below this much free disk space, so a full disk never takes the database down. */
export const MIN_FREE_DISK_BYTES = 2 * 1024 * 1024 * 1024;
/** Images recognised by their bytes (src/lib/image-sniff.ts) and shown as a preview. */
export const ALLOWED_MIME = ["image/webp", "image/jpeg", "image/png", "image/gif"] as const;
export type AllowedMime = (typeof ALLOWED_MIME)[number];

export const MAX_PROJECT_KEY = 10;
export const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9]{1,9}$/;

/** Password length (Better Auth enforces the same values, see src/lib/auth.ts). Set 2026-10-16. */
export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 128;

/**
 * Automatic sign-in link after a failed password sign-in of an account without a password
 * (Len, 2026-10-17): at most one mail per address in this window.
 */
export const NO_PASSWORD_LINKS_PER_EMAIL = 1;
export const NO_PASSWORD_LINK_WINDOW_MS = 15 * 60_000;

/**
 * Sign-in link requested for an address without an account (Len, 2026-10-19): instead of a link,
 * a hint to register – at most one mail per address in this window.
 */
export const NO_ACCOUNT_MAILS_PER_EMAIL = 1;
export const NO_ACCOUNT_MAIL_WINDOW_MS = 15 * 60_000;
/** Longest address the registration page takes over from its query (RFC 5321 path limit). */
export const MAX_EMAIL = 254;

/**
 * Self-chosen name of a dynamically registered OAuth client (connector). Longer names are cut at
 * registration and on the consent page – a long name could push the redirect host out of view.
 * Set 2026-10-17 (security review).
 */
export const MAX_OAUTH_CLIENT_NAME = 60;

/** Display name of a person (registration and the name suggested from the address). */
export const MAX_NAME = 100;

/**
 * Registration with name, address and password (Len, 2026-10-18, ADR 005): the account only
 * exists after the confirmation link. The pending registration lives this long.
 */
export const REGISTRATION_TTL_MS = 24 * 60 * 60_000;
/** Wrong passwords on the confirm page before the link is dead (the person registers again). */
export const MAX_REGISTRATION_ATTEMPTS = 5;
/** Registration requests per IP and per address (mails to one inbox) in this window. */
export const REGISTRATIONS_PER_IP = 10;
export const REGISTRATIONS_PER_EMAIL = 3;
export const REGISTRATION_WINDOW_MS = 15 * 60_000;
/** "You already have an account" mails per address and window (silently skipped above). */
export const ACCOUNT_EXISTS_MAILS_PER_EMAIL = 1;
/** Confirm attempts per IP and window, on top of the per-link counter. */
export const REGISTRATION_CONFIRMS_PER_IP = 20;
/** Longest stored continuation path (e.g. a connector's OAuth authorize URL). */
export const MAX_NEXT_PATH = 2000;

/** Onboarding wizard (docs/ONBOARDING.md §3): free text for "Woher kennst du uns? – Andere". */
export const MAX_SOURCE_OTHER = 100;
/** IANA time zone name, e.g. "America/Argentina/Buenos_Aires" (stored in user.timezone). */
export const MAX_TIMEZONE = 64;
/** Addresses in one paste of the wizard's invite step (the seat limit above still applies). */
export const MAX_INVITES_PER_STEP = 50;

/**
 * ClickUp CSV import (workspace export, 2026-11-14): a real export had 12.8 MB and 17,806 rows;
 * these leave room for larger teams. The file waits in Postgres (`import_upload`) until the
 * background run is through, at most IMPORT_UPLOAD_TTL_MS. Other tools keep their own, smaller
 * limits in src/lib/import/plan.ts (one project, written in one transaction).
 */
export const MAX_CLICKUP_CSV_BYTES = 50 * 1024 * 1024;
export const MAX_CLICKUP_CSV_ROWS = 50_000;
export const IMPORT_UPLOAD_TTL_MS = 24 * 60 * 60_000;

/**
 * ClickUp webhooks (ADR 008, addendum): a task event is a few KB (history items carry the changed
 * values, a comment event its text). Signed events per integration and minute before the
 * endpoint stops queueing and asks for a delta sync instead; open queue rows per integration
 * (one per task and kind) before the same happens.
 */
export const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;
export const WEBHOOK_EVENTS_PER_MINUTE = 600;
export const MAX_QUEUED_WEBHOOK_EVENTS = 5_000;

/**
 * OAuth clients a workspace admin creates for AI platforms without dynamic registration (Gemini
 * Enterprise; settings → API & KI). Set 2026-12-03.
 */
export const MAX_MANAGED_CLIENTS_PER_WORKSPACE = 5;
