# ADR 018 – Ordner und Listen im Space (wie ClickUp) und Übernahme aus ClickUp

**Datum:** 2026-11-19 · **Status:** angenommen (PR `feat/folders-lists`, Migration 0027)

## Kontext
ADR 016 legt die Begriffe fest: Space → Ordner (optional) → Liste → Aufgabe. Bisher kannte ein Space nur Aufgaben;
der ClickUp-Abgleich legte Ordner und Liste als Tags ab. Der echte ClickUp-Workspace (19.11.2026) hat 36 Spaces,
151 Ordner und 1.001 Listen, dazu 211 Felddefinitionen (150 verschiedene Namen) – die Kolleginnen und Kollegen finden
ihre Arbeit über diese Ordnung.

## Entscheidung
- **Tabellen** `space_folder` (Ordner im Space) und `task_list` (Liste im Space, optional in einem Ordner), jeweils
  mit `workspace_id` und `project_id`; `ticket.list_id` (optional). Fremdschlüssel über `(id, project_id)`: eine
  Aufgabe kann nur in einer Liste ihres eigenen Space liegen, eine Liste nur in einem Ordner ihres Space.
  `ON DELETE SET NULL (list_id)` bzw. `(folder_id)` steht in der Migration (Drizzle kann das nicht ausdrücken):
  **Ordner löschen** lässt die Listen direkt im Space, **Liste löschen** lässt die Aufgaben direkt im Space – es geht
  nie eine Aufgabe verloren. Space löschen/Workspace löschen räumt alles ab (Cascade).
- **Grenzen** (`limits.ts`): `MAX_FOLDERS_PER_SPACE = 200`, `MAX_LISTS_PER_SPACE = 500`, `MAX_LIST_NAME = 100`.
- **Aufgaben ohne Liste** bleiben erlaubt (alles von vor ADR 018, Aufgaben aus Quellen ohne Liste). Unteraufgaben
  übernehmen beim Anlegen die Liste der Eltern und ziehen beim Verschieben mit (wie in ClickUp).
- **Seitenleiste:** Jeder Space lässt sich aufklappen (Pfeil vor dem Namen) und zeigt Ordner und Listen mit offenen
  Aufgaben je Liste; „Neue Liste“ und „Neuer Ordner“ unter dem Space und im Space-Menü, im Ordner-Menü „Neue Liste
  im Ordner“, Umbenennen. Aufgeklappte Spaces und Ordner merkt sich `user_pref.expanded_folders` (wie die Gruppen).
  Anlegen und Umbenennen darf jedes Mitglied (wie Spaces), Löschen nur Admins (wie Gruppen), mit Rückfrage.
- **Space-Ansicht:** `?list=<id>` zeigt nur die Aufgaben der Liste, Überschrift „Space / Ordner / **Liste**“; neue
  Aufgaben (Schnelleingabe, „Aufgabe hinzufügen“, Board) landen in dieser Liste. Ohne `list` wie bisher der ganze
  Space. `list` gehört zu gespeicherten Ansichten. In der Aufgabe gibt es das Feld „Liste“ (Verschieben innerhalb des
  Space, Aktivität „hat die Aufgabe in die Liste … verschoben“). Der JSON-Export trägt `folder` und `list` je Aufgabe.
- **ClickUp-Übernahme (API und CSV):** Ordner und Liste werden echte Ordner und Listen im Space, keine Tags mehr.
  Zuordnung über `external_ref` (`folder`, `list`; API: ClickUp-ID, CSV: Space + Name als Hash). Ohne Verweis gilt
  „gleicher Name an gleicher Stelle ist dieselbe Liste“ – so finden API und CSV dieselbe Liste, und eine schon von
  Hand angelegte Liste wird übernommen. Eine hier gelöschte Liste bleibt gelöscht; eine in ClickUp umbenannte Liste
  wird mit umbenannt; eine in ClickUp verschobene Aufgabe wandert mit (innerhalb ihres Space).
- **Benutzerdefinierte Felder aus ClickUp** (ADR 017) kommen mit jeder Aufgabe (`custom_fields` der Task-Antwort,
  keine Extra-Anfragen): Felder mit gleichem Namen werden **ein** Feld (beim ersten Auftreten angelegt, gültig für die
  Spaces, in denen es vorkommt), Optionen nach Namen zusammengeführt und bei Bedarf ergänzt (Farbe aus ClickUp).
  Typen: Dropdown → Dropdown, Labels → Labels, Text/Kurztext/E-Mail/Telefon/Ort → Text, Zahl/Bewertung → Zahl,
  Währung → Zahl mit Einheit (EUR → €) und Nachkommastellen, Datum → Datum (Tag in Berlin), Checkbox, URL,
  Personen → Personen (Zuordnung wie bei den Zuständigen). **Nicht übernommen:** Formeln, Fortschritt, Verknüpfungen
  zu anderen Aufgaben (z. B. „Timing“), Dateien, Buttons, Abstimmungen – und Felder mit „ALT:“ im Namen
  (Entscheidung des Besitzers 19.11.2026). Gleichnamige Felder mit anderem Typ: der Wert wird passend umgewandelt
  (z. B. Checkbox → Option „Ja“, Dropdown-Wert → angehakt); passt er nicht, bleibt er weg. Leere Werte in ClickUp
  leeren das Feld. Werte werden ohne Aktivitätseinträge geschrieben (wie alles im Abgleich).

## Folgen
- Die Space-Seite liegt mit rund 199 KB knapp unter der JS-Grenze; die neuen Dialoge und die Filterleiste laden erst bei Bedarf. Die nächste
  Erweiterung dieser Seite braucht vorher eine Einsparung.
- Bereits importierte Aufgaben bekommen Liste und Felder erst, wenn sie sich in ClickUp ändern (unveränderte werden
  übersprungen). Auf ppm.brandnooz.de gab es vor ADR 018 keinen Import.
- Offen für den nächsten Block: ClickUp-kompatible Schnittstelle (Listen und Felder per API, alte ClickUp-IDs),
  Verknüpfungen zwischen Aufgaben („Timing“), Listen per Drag & Drop sortieren/verschieben, Listen in MCP.

## Verworfen
- **Liste als eigenes Projekt:** würde Aufgaben-IDs und Status je Liste trennen (ClickUp hat Status am Space).
- **Ordner/Liste weiter als Tags:** findet niemand wieder; Tags bleiben für echte ClickUp-Tags.
- **Felddefinitionen vorab je Liste abfragen** (`GET /list/{id}/field`): 1.000 Anfragen mehr, die Aufgaben bringen
  Definition und Wert ohnehin mit.
