# ADR 024 – Verantwortlich, Personen-Gruppen und längere Checkliste

**Datum:** 2026-12-02 · **Status:** angenommen (Branch `feat/verantwortlich-gruppen-checkliste`, Migrationen 0045/0046)

## Kontext
Feedback des Besitzers vom 02.12.2026 nach dem Umzug aus ClickUp:
1. In ClickUp gab es die Spalte **„Verantwortlicher“** (ein Personen-Feld). In PPM fehlt sie. Gewünscht:
   Die Person, die die Aufgabe erstellt hat, ist immer verantwortlich und lässt sich nicht entfernen.
   Weitere Personen kommen dazu und gehen wieder.
2. **Personen-Gruppen** aus ClickUp (z. B. „Grafik“) kamen nicht mit. Aufgaben, die nur „Grafik“
   zugewiesen sind, fehlen deshalb unter „Meine Aufgaben“.
3. Die **Checkliste** fasste nur 5 Punkte. Beim Import landete der Rest im Textblock, und bei mehr
   als 5000 Zeichen fehlte dort das Ende.

Entschieden am 02.12.2026: ein festes Feld für alle, echte Gruppen und ein Limit von 100 Punkten.

## Entscheidung
- **Verantwortlich:** `ticket.created_by` zählt immer. Weitere Personen stehen in der Tabelle
  `ticket_responsible`:
  - höchstens `MAX_EXTRA_RESPONSIBLES = 9`
  - nie der Ersteller selbst (Trigger `ticket_responsible_rules`)
  - Wird der Ersteller später gesetzt (Abgleich), verlässt er die Liste (Trigger `ticket_creator_not_responsible`).
  - In der UI gibt es die Spalte „Verantwortlich“ (`DATA_COLUMNS`) und eine Zeile in der Detailansicht.
    Der Ersteller hat dort keinen Entfernen-Knopf.
- **Personen-Gruppen:**
  - Tabellen: `user_group` (Name eindeutig ohne Groß-/Kleinschreibung, Farbe), `user_group_member` und
    `ticket_group_assignee`.
  - Limits:
    - `MAX_GROUPS_PER_WORKSPACE = 100`
    - `MAX_GROUPS_PER_TICKET = 5`
    - `MAX_GROUP_NAME = 50`
    - Alle drei sind auch als Trigger bzw. Spaltenbreite hinterlegt.
  - „Meine Aufgaben“ zeigt auch Aufgaben der eigenen Gruppen.
  - Verwaltung unter Einstellungen → Gruppen. Anlegen und Ändern dürfen nur Admins.
  - Änderungen landen im Änderungsprotokoll (Bereich `team`).
  - Eine persönliche Liste (ADR 023) bekommt nie Gruppen oder weitere Verantwortliche.
- **Checkliste:** `MAX_SUBTASKS = 100` (Trigger `enforce_max_subtasks` angepasst). Erst ab dem
  101. Punkt landet etwas im Textblock.
- **ClickUp-Abgleich:**
  - `creator` → `created_by`; `group_assignees` → Gruppen. Die Mitglieder kommen über `GET /group?team_id=`.
  - Bestehende Gruppen bekommen Mitglieder nur dazu, entfernt wird niemand.
  - Ein Personen-Feld namens „Verantwortlich…“/„Responsible…“ wird zu weiteren Verantwortlichen statt zu
    einem eigenen Feld. Die Spalte in der ClickUp-Ansicht wird zu „Verantwortlich“ (`config.responsibleFieldIds`).
  - Bei einer geänderten Aufgabe ergänzt der Abgleich fehlende Checklisten-Punkte (`mergeChecklist`).
- **Einmaliges Nachziehen:** Migration 0046 setzt bei eingerichteten ClickUp-Verbindungen
  `fullResync` und `refreshPeople`. Der nächste Lauf liest alles und trägt auch bei unveränderten Aufgaben nach:
  - den Ersteller, die Verantwortlichen und die Gruppen
  - die fehlenden Checklisten-Punkte
  - Erzeugte „Weitere Checklisten-Punkte“-Blöcke im Text baut er neu.
  - Titel, Status, Text und abgehakte Punkte, die hier geändert wurden, bleiben unverändert.

## Verworfen
- **„Verantwortlicher“ nur als importiertes Personen-Feld:** Es fehlt dann in Spaces ohne dieses Feld,
  und der Ersteller ließe sich entfernen.
- **Gruppen in einzelne Personen auflösen:** Das wäre schnell gebaut. Aber die Gruppe wäre weg, und neue
  Mitglieder sähen alte Aufgaben nicht. Außerdem wären es höchstens 10 Personen pro Aufgabe.
- **Kompletter Neu-Abgleich zum Nachziehen:** Er hätte hier geänderte Aufgaben mit dem alten ClickUp-Stand überschrieben.
