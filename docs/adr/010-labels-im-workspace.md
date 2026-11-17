# ADR 010 – Labels gelten für den ganzen Workspace

**Datum:** 2026-11-17 · **Status:** angenommen (Entscheidung des Besitzers, Vorbereitung ClickUp-Umzug)

## Kontext
Labels hingen an einem Projekt. Teams nutzen dieselben Tags (z. B. „Content“, „newsletter allgemein“,
Kundennamen) über viele Projekte hinweg – im ClickUp-Export von brandnooz sind es 76 Tags über 33 Spaces.
Pro Projekt hätte jedes Tag dutzendfach angelegt und gepflegt werden müssen. Außerdem fehlten Verwaltung
(umbenennen, umfärben, löschen), Filter nach mehreren Labels und Gruppieren nach Label.

## Entscheidung
- `label` gehört zum Workspace (`workspace_id`, FK mit Cascade), Name eindeutig **ohne Groß-/Kleinschreibung**
  (Unique-Index `label_workspace_name_ci` auf `(workspace_id, lower(name))`).
- `ticket_label` trägt `workspace_id`; FKs `(ticket_id, workspace_id)` und `(label_id, workspace_id)` halten
  Ticket und Label im selben Workspace (Mandantentrennung in der Datenbank).
- Migration `0021_workspace_labels.sql` übernimmt alle Labels. Gleichnamige Labels mehrerer Projekte werden
  zusammengeführt: Es bleibt das mit den meisten Tickets (Farbe bleibt), jedes Ticket behält sein Label.
- Anlegen bleibt im Ticket (jedes Mitglied); existiert der Name schon, wird dieses Label genommen
  (`ensureLabels()` in `db/queries/labels.ts`, auch für Import, ClickUp-Abgleich und Onboarding).
- Verwaltung unter **Einstellungen → Labels** nur für Admins, weil eine Änderung in allen Projekten wirkt.
  Umbenennen auf einen vergebenen Namen wird abgelehnt (kein stilles Zusammenführen).
- Filter: mehrere Labels, ein Ticket passt, wenn es **eines** davon trägt (`label=a,b` in der URL; alte
  gespeicherte Ansichten mit einem Label gelten weiter). „Gruppieren nach Label“: ein Ticket mit zwei Labels
  erscheint in beiden Gruppen, ohne Label unter „Ohne Label“.
- Export (Version 2): neu `labels` auf oberster Ebene; pro Projekt weiterhin die Labels, die seine Tickets
  tragen (für ältere Leser).

## Verworfen
- **Projekt-Labels behalten, plus globale Labels:** zwei Arten Labels mit gleichem Namen verwirren beim Filtern.
- **Groß-/Kleinschreibung unterscheiden:** „Content“ und „content“ wären zwei Labels – im ClickUp-Export
  kommen solche Varianten vor.
- **Filter „alle gewählten Labels“ (UND):** seltener gebraucht; ClickUp filtert Tags standardmäßig mit ODER.
