# CLAUDE.md – inhouseticket.com

Kontextdatei für Claude Code. Liegt im Repo-Root und wird bei jeder Session automatisch gelesen.

## Was ist das?
Schlankes, sehr schnelles, kostenloses Ticketing-System für Firmen-Teams. Liste + Kanban, Explorer-Sidebar (einklappbar), Auslastungs-Dashboard, MCP-Server für Claude. Details: `docs/KONZEPT.md`. Reihenfolge: `docs/SPRINTPLANNING.md`. Arbeitsweise: `docs/entwicklerregeln.md`.

@AGENTS.md

## Stack
- Next.js 16 (App Router, `output: standalone`), TypeScript strict, Tailwind CSS 4 (Tokens per `@theme` in `globals.css`, keine `tailwind.config`)
- PostgreSQL + Drizzle ORM (`src/db/schema.ts`, Migrations in `drizzle/`)
- Better Auth (Magic Link, nur Firmen-Domains)
- TanStack Query (Client-Cache, Optimistic Updates), dnd-kit (Kanban)
- Zod (Validierung Client + Server)
- Anhänge als Dateien auf der Platte (`FILES_DIR`, ADR 012); alte Bilder ≤ 100 KB in Postgres als `bytea` (ADR 002)
- Vitest (Unit), Playwright (E2E)
- Docker, EU-Hosting

## Befehle
```bash
pnpm dev            # Dev-Server auf http://localhost:3100 (UI-Vorschau: /dev/ui)
pnpm build          # Production-Build
pnpm lint           # ESLint
pnpm typecheck      # tsc --noEmit
pnpm test           # Vitest (Unit, ohne DB)
pnpm test:db        # Vitest gegen Postgres (Constraints, Trigger)
pnpm test:e2e       # Playwright
pnpm db:up          # Postgres 16 (Port 5442) + Mailpit (8025) per docker compose
pnpm db:generate    # Drizzle Migration erzeugen
pnpm db:migrate     # Migration ausführen
pnpm db:studio      # Drizzle Studio
ssh ppm "cd /opt/inhouseticket && ./update.sh sha-<commit>"   # Ausrollen auf Hetzner, ppm.brandnooz.de (docs/betrieb.md)
selfhost/           # Firmen-Instanz auf eigenem Server (SELF_HOSTED, src/lib/instance.ts; Anleitung: docs/selbst-hosten.md)
```

## Ordnerstruktur
```
src/
  app/                 # Routen (App Router)
    (auth)/            # Login, Verify
    (app)/[workspace]/ # Eingeloggter Bereich
    api/               # REST + MCP-Endpunkt; api/clickup/v2 = ClickUp-kompatible API (ADR 020, docs/clickup-schnittstelle.md)
  components/
    ui/                # Primitives (Button, Badge, Avatar …)
    tickets/ board/ explorer/ dashboard/
  db/                  # schema.ts, client.ts, queries/
  lib/
    limits.ts          # ALLE Limits zentral
    validation/        # Zod-Schemas
    auth.ts
    freemail.ts        # Blockliste Freemail-Domains
  mcp/                 # MCP-Server (Tools)
docs/
  KONZEPT.md
  SPRINTPLANNING.md
  entwicklerregeln.md
```

## Begriffe (ADR 016)
In der Oberfläche wie in ClickUp: Projekt = **Space**, Ticket = **Aufgabe**, Ordner der Seitenleiste = **Gruppe**. Code, Tabellen, URLs und API behalten `project`/`ticket`.
Im Space: **Ordner** (`space_folder`) → **Liste** (`task_list`, `ticket.list_id` optional), ADR 018 – nicht verwechseln mit der Gruppe (`folder`).

## Harte Regeln
1. **Mandantentrennung:** Jede Query filtert nach `workspaceId`. Nie ohne. Zugriff immer über `requireMember({ slug })` bzw. `requireMember({ workspaceId })` oder `requireRole(…, "admin")` aus `src/lib/authz.ts` – Nicht-Mitglieder bekommen 404. Server Actions prüfen selbst erneut (nie auf die Seite verlassen). Einzige Ausnahme: Betreiber-Übersicht `/admin` (`src/db/queries/admin.ts`, nur über `requireSuperadmin()`) – liest workspace-übergreifend **nur Kennzahlen und Besitzer-Kontakt, nie Ticket-Inhalte**.
2. **Limits nur aus `src/lib/limits.ts`:**
   - `MAX_USERS_PER_WORKSPACE = 100`
   - `MAX_TITLE = 500`, `MAX_DESCRIPTION = 5000`
   - `MAX_SUBTASKS = 100` (Checkliste, Tabelle `subtask`, seit 02.12.2026; Unteraufgaben als Tickets: Typ `subtask`, ADR 007)
   - `MAX_LABEL_NAME = 50` (Labels gelten für den ganzen Workspace, Name eindeutig ohne Groß-/Kleinschreibung, ADR 010)
   - `MAX_EXTRA_ASSIGNEES = 9` (weitere Personen neben der Hauptperson, Tabelle `ticket_assignee`, ADR 009)
   - Verantwortlich und Personen-Gruppen (ADR 024): Ersteller (`ticket.created_by`) zählt immer, dazu `MAX_EXTRA_RESPONSIBLES = 9` (`ticket_responsible`); Gruppen `user_group` mit Mitgliedern, `MAX_GROUPS_PER_WORKSPACE = 100`, `MAX_GROUPS_PER_TICKET = 5`, `MAX_GROUP_NAME = 50`; „Meine Aufgaben“ zeigt auch Aufgaben der eigenen Gruppen
   - Benutzerdefinierte Felder (ADR 017): `MAX_CUSTOM_FIELDS = 300` pro Workspace, `MAX_CUSTOM_FIELD_OPTIONS = 300` pro Feld, `MAX_CUSTOM_FIELD_NAME = 100`, `MAX_CUSTOM_FIELD_TEXT = 5000`; Werte geprüft mit `normalizeFieldValue` (`src/lib/custom-fields.ts`)
   - Ordner und Listen im Space (ADR 018): `MAX_FOLDERS_PER_SPACE = 200`, `MAX_LISTS_PER_SPACE = 500`, `MAX_LIST_NAME = 100`
   - Änderungsprotokoll (ADR 019): `CHANGE_LOG_RETENTION_DAYS = 730`, Seite 100 Einträge, CSV höchstens 50 000; Strukturänderungen per `logChange()` (`src/db/queries/change-log.ts`), Aufgaben-Aktivität füllt der Trigger `activity_fill`
   - Timings und Ordner-Vorlagen (ADR 022): `ticket.timing_anchor_id` + `timing_rule`, Regeln in `src/lib/timing.ts` (Kalendertage, nie Wochenende, genannte Wochentage bleiben); Stichtag verschoben → fragen („Mitverschieben“); `space_folder.is_template`, Kopie mit `MAX_TEMPLATE_TASKS = 1000`
   - Persönliche Liste (ADR 023): `project.owner_user_id` = privater Space, nur die Besitzerin/der Besitzer sieht ihn (auch Admins nicht); jede neue Lese- oder Schreibstelle für Spaces/Aufgaben prüft über `src/db/queries/privacy.ts`, Team-Ansichten/Export/ClickUp-API lassen ihn ganz weg
   - ClickUp-Abgleich (ADR 021): Anhänge in der Detail-Phase (`GET /task/{id}`), nur von `*.clickup-attachments.com`, ohne Token; Personen ohne Konto → `config.fallbackUserId` (Standard: Mitglied `clickup@…`)
   - Anhänge (ADR 012): `MAX_FILE_BYTES = 50 MB` pro Datei, `MAX_ATTACHMENTS_PER_TICKET = 100`, Dateien im Dateispeicher (`FILES_DIR`, `src/lib/file-store.ts`); erlaubt nur Endungen aus `src/lib/file-types.ts`, Programme/Skripte per Magic-Bytes abgelehnt, alles außer Vorschaubildern als Download ausgeliefert. Alte Bilder bis `MAX_ATTACHMENT_BYTES = 100 * 1024` bleiben in Postgres.
   - `ALLOWED_MIME = ['image/webp','image/jpeg','image/png','image/gif']` (Vorschau) → serverseitig per Magic-Bytes prüfen, nicht nur MIME-Header
3. **Erlaubte Domains (ADR 019):** Ist `ALLOWED_EMAIL_DOMAINS` gesetzt (Firmeninstanz), kommen nur diese Domains hinein – Registrierung, Anmeldung, Sitzungen, Einladungen, ohne Ausnahmen (`src/lib/allowed-email.ts`). Sonst gilt:
   **Firmen-E-Mail:** Registrierung mit Freemail-Domain (gmail, gmx, web.de, t-online, outlook, hotmail, yahoo, icloud, proton …) wird abgelehnt. Liste in `src/lib/freemail.ts`, erweiterbar. Ausnahme nur für Adressen in `SUPERADMIN_EMAILS` oder `TESTER_EMAILS` (Env, nie im Code; Tester ohne Admin-Rechte, `isExemptEmail()` in `src/lib/superadmin.ts`); deren Workspace hängt an der vollen Adresse statt an der Domain (`src/lib/workspace-domain.ts`), Beitritt per Domain ist dort ausgeschlossen.
4. **Speed:** JS ≤ 200 KB gzip pro Seite (eigener Code ≤ 50 KB über Next.js/React); Client-Komponenten importieren nie Zod/Validierung/DB (Test `client-imports.test.ts`). Optimistic Updates für Status, Priorität, Zuweisung, Drag & Drop. Keine Spinner bei Inline-Edits. Keine schweren Libraries (kein Moment.js, kein Lodash komplett, keine UI-Kits mit großem Runtime).
5. **Barrierefreiheit:** Alle Aktionen per Tastatur, Fokus-Ringe sichtbar, Kontrast WCAG AA – auch bei den bunten Farben.
6. **Sprache:** UI Deutsch (i18n-fähig vorbereitet), Code/Kommentare Englisch.

## Design-Tokens (Kurzfassung)
- Theme „Emu“ wie emuchat (Redesign X2): warmes Braun, weißer Inhalt (`--content`), warme Seitenleiste (`--sidebar`), Werte gleich halten (`tokens.test.ts`).
- Icons nur aus `src/components/ui/icons.tsx` (Lucide, gleiche Version wie emuchat); Ticket-Bausteine (Status-Label, Priorität, Fälligkeit) in `components/tickets/ticket-ui.tsx`.
- Farbe kommt über **Projektfarben**, **Prioritäten** und **Status** – nicht über Flächen.
- Font: Inter (UI, `@fontsource-variable/inter`), JetBrains Mono (Ticket-Keys).
- Details siehe `docs/KONZEPT.md` → Abschnitt Design.

## Definition of Done
- Typecheck, Lint, Tests grün
- Limits serverseitig erzwungen + getestet
- Funktioniert per Tastatur und in Dark Mode
- Kein Query ohne Workspace-Scope
