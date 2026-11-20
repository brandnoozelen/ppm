# ADR 022 – Timings (Stichtage) und Ordner-Vorlagen

**Datum:** 2026-11-20 · **Status:** angenommen (PR `feat/timings`, Migration 0030)

## Kontext
In ClickUp hat jeder Box-Ordner eine Liste „Timings“ mit den Stichtagen (interne acm Deadline, Anlieferung
Produktmuster, Magazin Druck, Packstart, Hauptversand). Aufgaben hängen über das Beziehungsfeld „Timing“ an
einem Stichtag; „Timing in Worten“ sagt den Abstand („2 Tage vor Magazin Druck“, „1 Woche nach HV“,
„Fr nach HV“). Fälligkeiten trägt das Team von Hand ein. Neue Boxen entstehen als Kopie einer Ordner-Vorlage
(„NEU: brandnooz Box 2026 Vorlage“); ClickUp lässt die Kopie beim Anlegen nicht bearbeiten.

Gemessen am 20.11.2026 (nur lesend): In der Vorlage 63 von 111 Aufgaben verknüpft; in der Box Juli nur 3 von
129, aber fast alle mit Text. Von 115 vergleichbaren Aufgaben passten 89 in Kalendertagen, 10 in Werktagen,
16 waren von Hand abweichend gesetzt. Ordner-Vorlagen sind über die ClickUp-API nicht lesbar (nur Aufgaben-Vorlagen).

Entscheidungen des Besitzers (20.11.2026): echte Verknüpfung; **Kalendertage**; **kein Wochenende**; beim
Verschieben eines Stichtags **fragen**, nicht automatisch verschieben.

## Entscheidung
- **Timing an der Aufgabe:** `ticket.timing_anchor_id` (Stichtag = andere Aufgabe im selben Space, FK über
  `(id, project_id)`, beim Löschen des Stichtags `SET NULL`) und `ticket.timing_rule` (Text, ≤ 100 Zeichen).
  Kein benutzerdefiniertes Feld: „Timing“ und „Timing in Worten“ werden beim Import nicht als Felder angelegt.
- **Regel lesen** (`src/lib/timing.ts`, rein, auch im Browser): „N Tag(e)/Woche(n)/Monat(e) vor|nach …“,
  „Fr nach HV“, „2. So nach HV“; leer oder nur der Name des Stichtags = am Stichtag; „ab“/„bis“/Klammern werden
  ignoriert; „HV“ = Hauptversand. Nicht Berechenbares („2. Woche des Folgemonats“) bleibt Handarbeit.
- **Rechnen:** Kalendertage; Monate behalten den Tag (Monatsende begrenzt); fällt ein Ergebnis auf Samstag oder
  Sonntag, gilt der Freitag davor. Ein ausdrücklich genannter Wochentag („So nach HV“) bleibt, wie geschrieben.
- **Setzen:** Neuer Stichtag oder neue Regel setzt die Fälligkeit nach der Regel (außer dieselbe Änderung setzt
  ein Datum). Aktivität „hat das Timing … gesetzt“.
- **Mitverschieben:** Ändert sich das Datum eines Stichtags, fragt PPM („N Aufgaben hängen an diesem Stichtag.
  Mitverschieben?“). Verschoben werden nur Aufgaben, deren Datum noch der Regel vom alten Datum entspricht –
  von Hand geänderte bleiben. Aktivität „hat das Fälligkeitsdatum mit „…“ auf … verschoben“.
  `POST /api/w/{ws}/tickets/{id}/timing-shift` `{ from }`.
- **Ordner-Vorlagen:** `space_folder.is_template`. Ordner-Menü „Als Vorlage markieren“, Space-Menü
  „Ordner aus Vorlage …“: Vorlage, Ziel-Space, Name → Stichtage eingeben → Vorschau aller Aufgaben mit
  berechnetem Datum, jedes Datum änderbar, Aufgaben abwählbar → anlegen. Kopiert in einer Transaktion: Listen,
  Aufgaben (Titel, Beschreibung, Typ/Hierarchie, Priorität, Personen, Tags, Felder, Checkliste offen, Timing auf
  die kopierten Stichtage). Status = erster offener Status des Ziel-Space. Nicht kopiert: Kommentare, Dateien,
  Start. Ohne Benachrichtigungen (wie ein Import). Höchstens `MAX_TEMPLATE_TASKS = 1000` Aufgaben.
  Felder, die auf andere Spaces begrenzt sind, gelten danach auch im Ziel-Space. Änderungsprotokoll: „hat den
  Ordner aus der Vorlage „…“ angelegt“, „hat den Ordner als Vorlage markiert“.
- **Import (ClickUp):** „Timing in Worten“ → Regel; „Timing“ (Beziehung) → Stichtag über `external_ref`
  (`external_anchor_id`, nach jedem Lauf wie die Eltern verknüpft). Ohne Beziehung: die Aufgabe im selben Ordner,
  deren Titel die Regel nennt (Liste „Timings“ bevorzugt). Fälligkeiten kommen aus ClickUp, sie werden beim
  Import nicht neu gerechnet. Die ClickUp-Vorlage „NEU: brandnooz Box 2026 Vorlage“ kommt als normaler Ordner
  und wird in PPM einmal als Vorlage markiert.
- **Meldungen bei offenem Fenster:** Ein modales Fenster macht alles außerhalb unbedienbar; Meldungen
  (Toasts) erscheinen deshalb im offenen Fenster, damit „Mitverschieben“ und „Erneut versuchen“ klickbar bleiben.

## Folgen
- Die Space-Seite bleibt unter 200 KB JS (Rückfrage und Konfetti laden erst bei Bedarf; Feld und Dialog liegen
  in nachgeladenen Teilen).
- Die ClickUp-kompatible Schnittstelle (ADR 020) liefert „Timing“/„Timing in Worten“ nicht als `custom_fields`;
  das Portal nutzt sie nicht.
