# ADR 020 – ClickUp-kompatible Schnittstelle für das B2B-Portal

**Datum:** 2026-11-20 · **Status:** angenommen (PR `feat/clickup-api`)

## Kontext
Das B2B-Portal (Rails, Google Cloud) legt über die ClickUp-API v2 je Box Hersteller-Aufgaben an, setzt
Felder, findet Ordner/Listen/Aufgaben über ihren Namen und Manager über ihre E-Mail
(„Click-Up endpoints.pdf“, 10 Aufrufe). Entscheidung des Besitzers (18.11.): Variante A – PPM spricht
ClickUp, das Portal tauscht nur Basis-URL und Token; alte ClickUp-IDs, Namen und PPM-IDs gelten.

## Entscheidung
- **Route** `src/app/api/clickup/v2/[...path]/route.ts` (ein Handler, Verteilung nach Methode und Pfad),
  Lese-Seite in `src/db/queries/clickup-compat.ts`, Übersetzung der Eingaben in `src/lib/clickup-compat.ts`.
- **Anmeldung:** persönliche PPM-API-Tokens (`iht_…`, wie MCP) roh oder als Bearer im `Authorization`-Header;
  die Rechte sind die der Person, Änderungen laufen über `createTicket`/`updateTicket` (Regeln, Grenzen,
  Aktivität „via API“, Änderungsprotokoll). Tokens von Adressen außerhalb von `ALLOWED_EMAIL_DOMAINS` gelten
  nicht. 300 Anfragen/Minute je Token. Fehler in ClickUps Form `{ err, ECODE }`.
- **IDs:** Eingehend gilt eine ClickUp-ID aus `external_ref` (space, folder, list, task, field – Felder werden
  ab jetzt beim Import mit ihrer ClickUp-ID verknüpft, mehrere IDs → ein Feld), eine PPM-UUID oder ein
  Aufgaben-Schlüssel (`MKT-12`). Ausgehend die ClickUp-ID, wo es eine gibt, sonst die PPM-ID. Nutzer: die
  ClickUp-ID aus der bestätigten Personen-Zuordnung (`field_mapping` „user“), sonst die PPM-ID; auch die
  E-Mail wird als ID angenommen.
- **Formen wie ClickUp:** Team mit Mitgliedern, Spaces mit Status (`open`/`custom`/`closed`), Ordner mit Listen,
  Aufgaben (Status, Priorität 1–4, Zeiten in ms, Tags, Personen, `custom_fields` mit `type_config`; Dropdown-Wert
  als Position wie in ClickUp), Seiten zu 100 mit `last_page`, erledigte Aufgaben nur mit `include_closed`.
- **Löschen von Aufgaben** gibt es damit zum ersten Mal (`deleteTicket`): Unteraufgaben gehen mit (Trigger
  aus Migration 0015), das Änderungsprotokoll behält einen Eintrag „hat die Aufgabe gelöscht“ (ADR 019).

## Bewusst nicht
- Schreiben von Spaces, Ordnern, Listen und Feld-Definitionen über diese Schnittstelle (das Portal braucht es
  nicht), Kommentare, Anhänge, Zeiterfassung, Webhooks, OAuth-Apps von ClickUp.
- Mehrere Unteraufgaben-Ebenen: eine Unter-Unteraufgabe hängt unter der obersten Aufgabe (wie beim Import).
