# ADR 023 – Persönliche Liste

**Datum:** 2026-11-24 · **Status:** angenommen (PR `feat/personal-list`, Migration 0031)

## Kontext
In ClickUp hat jede Person unter „Meine Aufgaben“ eine **Persönliche Liste** mit Schloss: Aufgaben nur für sich
selbst. Die ClickUp-API gibt diese Listen nicht heraus. Lesend geprüft am 24.11.2026: 36 Spaces mit 1002 Listen,
aber keine persönliche Liste, auch nicht die des Token-Inhabers. Der Abgleich kann sie also nicht mitnehmen.
Bisher sah in PPM jedes Mitglied alles. Der Besitzer hat entschieden (24.11.2026), dass PPM eine private
Liste wie in ClickUp bekommt. Ihren Inhalt überträgt jede Person selbst.

## Entscheidung
- **Ein privater Space pro Person und Workspace:** `project.owner_user_id` (FK auf `user`, beim Löschen
  `CASCADE`, eindeutig pro Workspace und Person). Name „Persönliche Liste“, Schlüssel `P` + 5 Zufallszeichen.
  Das Layout legt den Space beim ersten Laden an (`ensurePersonalList`, `src/db/queries/personal.ts`).
  `/[workspace]/personal` ist der Ausweichweg.
- **Navigation:** Eintrag „Persönliche Liste“ mit Schloss direkt unter „Meine Aufgaben“. Der Space steht nicht
  im Baum der Seitenleiste.
- **Inhalt:** Der Space hat keine Ordner und keine Listen (`activeSpace` und die Umbenennen- und
  Löschen-Funktionen lehnen ab). Zuständig kann nur die Besitzerin oder der Besitzer sein (`invalid_assignee`).
  Eine neue Aufgabe gehört ohne Angabe ihr bzw. ihm, damit sie unter „Meine Aufgaben“ erscheint.
  @-Erwähnungen benachrichtigen niemanden.
- **Sichtbarkeit:** Nur die Besitzerin oder der Besitzer sieht den Space, auch Admins nicht.
  - Die Prüfungen liegen in `src/db/queries/privacy.ts`:
    - `projectVisibleTo`, `ticketVisibleTo` und `hiddenProjectIds` für Abfragen
    - `canSeeProject`, `canSeeTicket` und `projectOwner` für Prüfungen nach ID
  - Für Fremde gibt es den Space nicht (404 bzw. `not_found`):
    - Space-Seite und Einstellungen
    - Aufgabenliste, Aktivität und Teile (Checkliste, Kommentare, Anhänge)
    - Anhang-Download
    - Suche, „Meine Aufgaben“ mit `?user=` sowie MCP (Suche, Aufgabe, Space)
    - alle Schreibwege: `insertTicket`, `updateTicketTx`, `deleteTicket`, `convertChecklistItem`,
      `shiftTimingFollowers`, Checkliste, Kommentare, Anhänge, gespeicherte Ansichten, Space bearbeiten
  - Ganz ausgenommen, für alle:
    - Seitenleisten-Baum, Übersicht, Dashboard (Auslastung zählt sie nicht), Admin-Zahlen
    - Feld-Einstellungen, Export, Änderungsprotokoll (auch nach dem Löschen des Space)
    - ClickUp-kompatible API, auch mit dem Token der Besitzerin oder des Besitzers
- **Nicht vorgesehen:** Archivieren, Verschieben in Gruppen, Vorlagen, Abgleich. Aufgaben zwischen Spaces
  verschieben gibt es in PPM ohnehin nicht.

## Folgen
- Neue Lesewege für Spaces oder Aufgaben brauchen eine dieser Prüfungen. Abfragen, die mehrere Spaces zeigen,
  filtern mit `ticketVisibleTo(ws, viewer)` bzw. `sharedProject`. `listTickets`, `listTicketsInList`,
  `findProjectByKey`, `searchTickets` und `listMyTasks` verlangen den Betrachter als Parameter.
- Den Schutz prüft `src/db/__tests__/personal.db.test.ts`: Ein Admin findet nichts und kann nichts schreiben.
