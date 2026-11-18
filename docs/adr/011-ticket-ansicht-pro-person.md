# ADR 011 – Ticket-Ansicht pro Person: großes Fenster oder angedockte Seitenleiste

**Datum:** 2026-11-17 · **Status:** angenommen (Entscheidung des Besitzers: großes Fenster wie ClickUp als Standard)

## Kontext
Ein Ticket öffnete sich als modales Slide-over rechts, fest 560 px breit; die Liste dahinter war gesperrt.
Wer aus ClickUp kommt, erwartet ein großes Fenster in der Mitte; wer viele Tickets nacheinander bearbeitet,
will die Liste daneben sehen und die Breite selbst bestimmen.

## Entscheidung
- Einstellung pro Person und Workspace in `user_pref`: `ticket_view` (`modal` | `panel`, Standard `modal`) und
  `ticket_panel_width` (360–1200 px, `null` = 560). Regeln und Grenzen in `src/lib/ticket-view.ts`, Checks in
  Migration `0022_ticket_view_pref.sql`.
- **Großes Fenster** (`Dialog placement="wide"`): bis 1200 px breit, ab `lg` zweispaltig – links Felder,
  Beschreibung, Hierarchie, Checkliste; rechts Kommentare, Aktivität, Dateien. Modal wie bisher (Fokus-Falle,
  Esc, Fokus zurück zur Zeile).
- **Seitenleiste** (`TicketPanel`): fest rechts unter der Kopfzeile, **nicht modal** – die Liste bleibt
  bedienbar, der Inhalt bekommt rechts Platz (`padding-right` am `<main>`). Breite per Ziehgriff (Maus,
  Touch) und Tastatur (`role="separator"`, ←/→ je 40 px, Pos1/Ende), gespeichert pro Person. Esc im Panel
  schließt. Die Ticket-Tastenkürzel (1–4, A, D, ↑/↓) gelten dort nur, solange der Fokus im Panel ist.
- Umschalten über ein Symbol oben im Ticket. Unter 768 px Breite deckt die Seitenleiste die Seite ganz ab
  (reines CSS). Bewusst **keine** Breitenabfrage per JavaScript (`matchMedia` über `useSyncExternalStore`):
  deren Neuzeichnen direkt nach dem Hydrieren setzte die Projektansicht zurück (e2e `ticket-hierarchy`).

## Verworfen
- **Breite nur im Browser (`localStorage`):** ginge verloren beim Gerätewechsel; die übrigen Ansichts-
  Einstellungen (Spalten, Konfetti) liegen auch in `user_pref`.
- **Seitenleiste als Standard:** der Besitzer will das ClickUp-Verhalten als Standard.
- **Eigene Ticket-Seite statt Fenster:** verliert den Listenkontext und die ↑/↓-Navigation.
