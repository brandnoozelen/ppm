# ADR 021 – ClickUp-Anhänge übernehmen, Ersatzperson für Personen ohne Konto

**Datum:** 2026-11-20 · **Status:** angenommen (PR `feat/clickup-attachments`, Migration 0029)

## Kontext
Der ClickUp-Abgleich (ADR 008) ließ Anhänge weg, und Aufgaben ehemaliger Kolleginnen und Kollegen blieben
ohne Zuständige. Wunsch des Besitzers (20.11.2026): Anhänge mitnehmen; alles von Personen, die es in PPM
nicht gibt, bekommt das Konto „ClickUp“ (`clickup@brandnooz.de`).

## Entscheidung: Anhänge
- Gemessen am echten Workspace (20.11.): Die Aufgabenliste (`GET /team/{id}/task`) liefert **keine**
  `attachments`, nur `GET /task/{id}`. Die Datei-Links (`*.clickup-attachments.com`) laden **ohne** Token;
  der Token wird dorthin nie geschickt, andere Hosts werden abgelehnt.
- Abgerufen wird in der zweiten Phase des Abgleichs (dort, wo die Kommentare je Aufgabe geholt werden, auch
  bei Webhook-Ereignissen): `pullAttachments` → `saveAttachments` → `createAttachment` (Dateispeicher, ADR 012:
  50 MB, erlaubte Typen, höchstens 100 je Aufgabe). Hochgeladen von der zugeordneten Person (sonst Ersatzperson,
  sonst wer den Abgleich gestartet hat), Aktivität „hat … angehängt“ via API.
- Idempotent über `external_ref` (`attachment`, neu in Migration 0029). Was der Speicher dauerhaft ablehnt
  (Typ, Größe, 100 voll) oder in ClickUp weg ist, wird als übersprungen vermerkt und nicht erneut geladen; ein
  voller Datenträger beendet den Lauf (nächster Versuch beim nächsten Lauf). Gelöschte Anhänge und Ordner
  bleiben weg. Zähler „Anhänge“ im Protokoll des Abgleichs.
- Aufwand: eine zusätzliche Anfrage je Aufgabe im ersten Lauf (bei ~17 000 Aufgaben und 90/min einige Stunden
  im Hintergrund, verteilt über mehrere Läufe); danach nur für geänderte Aufgaben.

## Entscheidung: Ersatzperson
- `integration.config.fallbackUserId`: Mitglied, das die Arbeit von Personen ohne Konto hier bekommt.
  Nicht gesetzt = automatisch das Mitglied, dessen Adresse mit `clickup@` beginnt (falls vorhanden); `""` =
  niemand. Wählbar in Integrationen → ClickUp → Zuordnung („Ersatzperson …“).
- Gilt für Zuständige, weitere Personen, Personen-Felder, Kommentare (der ursprüngliche Name bleibt im
  Kommentarkopf stehen) und Anhänge; im API-Abgleich wie im CSV-Import. Eine von Hand gewählte Person geht vor.
- Nicht übernommen: der Ersteller einer Aufgabe (liefert die ClickUp-Aufgabenliste nicht verlässlich) – Ersteller
  bleibt, wer den Abgleich gestartet hat.
