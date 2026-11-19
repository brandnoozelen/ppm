# ADR 017 – Benutzerdefinierte Felder

**Datum:** 2026-11-19 · **Status:** angenommen (Wunsch des Besitzers, Vorbereitung ClickUp-Umzug)

## Kontext
brandnooz nutzt in ClickUp 211 Feld-Definitionen in 36 Spaces. Viele davon sind dasselbe Feld mehrfach, weil es in
jedem Space einzeln angelegt wurde: „Monat“ (Dropdown, 12 Werte), „Produktprofil“ (Dropdown) und „Produkt“ (Labels,
68 Werte) gibt es in allen 37 Box-Spaces. Fast alle Felder hängen am Space, kaum eines an Ordner oder Liste.

## Entscheidung
- **Ein Feld gehört dem Workspace** (`custom_field`, Name eindeutig ohne Groß-/Kleinschreibung) und gilt für
  **alle Spaces** oder für **ausgewählte** (`custom_field_space`). Gleichnamige ClickUp-Felder werden beim Umzug zu
  einem Feld zusammengefasst, Optionen vereinigt.
- **Typen** (Namen wie in ClickUp): Text, Zahl (mit Einheit wie €/% und Nachkommastellen – deckt ClickUp „Währung“
  und „manueller Fortschritt“ ab), Datum, Checkbox, Link, Dropdown, Labels (Mehrfachauswahl), Personen.
  Nicht als Feld: ClickUp-Formeln und automatischer Fortschritt (rechnet ClickUp selbst), Datei-Felder (werden
  Anhänge), Verknüpfungen zu Listen/Aufgaben (kommen mit der Listen-Ebene).
- **Werte** in `ticket_field_value` (eine Zeile je Aufgabe und Feld, `jsonb`; keine Zeile = leer). Form je Typ und
  Prüfung in `src/lib/custom-fields.ts` (`normalizeFieldValue`), auf dem Server vor jedem Speichern. Dropdown und
  Labels speichern die **Options-Id**: Umbenennen einer Option ändert alle Aufgaben mit; Entfernen löscht den Wert
  aus allen Aufgaben (mit Rückfrage). Personen müssen aktive Mitglieder sein.
- Der Feldtyp ist nach dem Anlegen fest (Werte würden nicht mehr passen).
- **Anlegen, ändern, löschen:** Admins unter Einstellungen → Felder. **Werte setzen:** alle Mitglieder in der Aufgabe,
  per REST (`fields` im Ticket-Patch, Feld-Id → Wert) und per MCP (`fields` nach Feldname, Optionen per Name).
  Jede Änderung landet im Verlauf.
- Limits in `src/lib/limits.ts`: `MAX_CUSTOM_FIELDS = 300` pro Workspace, `MAX_CUSTOM_FIELD_OPTIONS = 300` pro Feld,
  `MAX_CUSTOM_FIELD_NAME = 100`, `MAX_CUSTOM_FIELD_TEXT = 5000`.

## Verworfen
- **Felder je Space einzeln wie in ClickUp:** 37-mal „Monat“ – Filtern und Auswerten über Spaces hinweg wäre
  unmöglich, und die Kolleginnen und Kollegen sehen ohnehin denselben Namen.
- **Eigene Spalte je Feld in `ticket`:** Schemaänderung bei jedem neuen Feld.
