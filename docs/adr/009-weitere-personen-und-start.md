# ADR 009 – Weitere Personen und Startdatum am Ticket

**Datum:** 2026-11-17 · **Status:** angenommen (Vorbereitung des ClickUp-Umzugs bei brandnooz)

## Kontext
Ein Ticket hatte genau eine zuständige Person und nur ein Fälligkeitsdatum. Ein ClickUp-Export von brandnooz
(17.806 Aufgaben) zeigt: 2.765 Aufgaben haben 2 bis 7 Personen, 664 ein Startdatum. Beim Umzug ginge beides
verloren (bisher: „die erste Person gewinnt“, Startdatum wird ignoriert).

## Entscheidung
- `ticket.assignee_id` bleibt die **Hauptperson** (Gruppierung „nach Person“, Sammel-Aktionen, Schnell-Anlage
  mit `@name` unverändert). Neu: Tabelle `ticket_assignee` (ticket_id, workspace_id, user_id) für **weitere
  Personen**, höchstens `MAX_EXTRA_ASSIGNEES` = 9 (zusammen 10).
- Regeln doppelt (Entwicklerregeln §4): App in `db/queries/tickets.ts` (nur aktive Mitglieder, ohne Hauptperson,
  ohne Doppelte), Datenbank in Migration `0020_extra_assignee_limit.sql`:
  - Trigger `ticket_assignee_rules` (BEFORE INSERT): Limit, Ticketzeile `FOR UPDATE` gesperrt; die Hauptperson
    darf nicht zusätzlich eingetragen werden.
  - Trigger `ticket_main_assignee_not_extra` (AFTER UPDATE OF assignee_id): wer Hauptperson wird, verlässt die
    Liste der weiteren Personen.
- Wer mitarbeitet, zählt überall mit: Filter „Ich“/Person, „Meine Aufgaben“, Auslastung im Dashboard,
  Benachrichtigung „zugewiesen“/Statuswechsel und die Erinnerung „morgen fällig“.
- `ticket.start_at` (Tag wie `due_at`, UTC-Mitternacht), Check `ticket_start_not_after_due`. Beim Umzug wird ein
  Start nach der Fälligkeit verworfen statt den Import scheitern zu lassen.
- ClickUp (API und CSV): erste zugeordnete Person → Hauptperson, die übrigen → weitere Personen. Beim erneuten
  Abgleich folgen die Personen der Quelle (wie die Hauptperson bisher).
- Export (Version bleibt 2): `further_assignees` (E-Mails) und `start_date`; Leser behandeln fehlende Felder
  als leer. MCP: `further_people` und `start_date` beim Anlegen/Ändern, Anzeige im Ticket.

## Verworfen
- **Alle Personen gleichberechtigt in einer Tabelle, `assignee_id` entfernen:** sauberer, aber berührt jede
  Liste, Gruppierung, Sammel-Aktion, API und MCP gleichzeitig; „Gruppieren nach Person“ bräuchte Tickets in
  mehreren Gruppen. Die Hauptperson entspricht außerdem dem, was ClickUp als erste Person anzeigt.
- **Nur App-Prüfung:** gleichzeitige Änderungen könnten das Limit überschreiten.
