# ADR 019 – Nur eigene Domains, Änderungsprotokoll

**Datum:** 2026-11-19 · **Status:** angenommen (Wunsch des Besitzers, PR `feat/domains-audit`, Migration 0028)

## Kontext
Die Firmeninstanz ppm.brandnooz.de ist nur für brandnooz und niceria. Bisher sperrte `BETA_ALLOWED_DOMAINS` nur das
**Registrieren** fremder Domains – Eingeladene, Tester und Betreiber kamen trotzdem hinein, bestehende Konten
blieben. Außerdem soll nachvollziehbar sein, wer wann was in den Projekten geändert hat; die Aktivität je Aufgabe
gab es schon, nicht aber Änderungen an Spaces, Status, Ordnern, Listen, Feldern, Tags und Mitgliedern – und keine
Übersicht.

## Entscheidung: Domains
- Neue Einstellung `ALLOWED_EMAIL_DOMAINS` (kommagetrennt, exakte Domains, keine Subdomains). Gesetzt = streng,
  **ohne Ausnahmen** (Entscheidung 19.11.2026): Registrierung, Bestätigung, Anmelden mit Passwort und per Link,
  jede neue Sitzung (Datenbank-Hook `session.create` – deckt auch Connector-Logins ab), bestehende Sitzungen
  (`getSession` behandelt sie als abgemeldet), Passwort-vergessen (keine Mail, gleiche Antwort) und Einladungen
  (`notAllowed`, wird nicht eingeladen). Ohne die Einstellung gelten die bisherigen Regeln (Freemail-Sperre, Beta).
- `src/lib/allowed-email.ts` (`domainAllowed`, `emailAllowed`, `refusal`). API-Tokens bestehender fremder Konten
  sind nicht eigens gesperrt – auf ppm.brandnooz.de gab es keine solchen Konten (geprüft 19.11.2026).

## Entscheidung: Änderungsprotokoll
- **Eine Tabelle:** `activity` (bisher Aktivität je Aufgabe) wird zum Protokoll. Neu: `entity` (task, space,
  status, group, folder, list, field, tag, member, integration), `project_id` (ohne FK – überlebt den Space),
  `subject` (lesbarer Stand, z. B. „MKT-12 · Banner gestalten“), `actor_name` (Name zum Zeitpunkt, bleibt nach dem
  Löschen des Kontos). `ticket_id` jetzt `ON DELETE SET NULL` statt Cascade: Einträge überleben die Aufgabe.
- Ein **Trigger** (`activity_fill`, Migration 0028) füllt Space, Betreff und Namen für jede Aufgaben-Zeile – alle
  bisherigen Schreibstellen (Aufgaben, Checkliste, Anhänge, Felder, Import, Abgleich) bleiben unverändert;
  vorhandene Zeilen werden in der Migration nachgetragen.
- **Strukturänderungen** schreiben die Server-Aktionen mit `logChange()`: Space angelegt/geändert (Name, Farbe,
  Icon mit vorher/nachher)/archiviert/wiederhergestellt/in andere Gruppe, Status angelegt/geändert/gelöscht (mit
  Ziel der Aufgaben), Gruppen, Ordner, Listen (angelegt/umbenannt/gelöscht), Felder (angelegt/umbenannt/Optionen/
  Spaces/gelöscht), Tags, Mitglieder (eingeladen/Rolle/entfernt). Reines Umsortieren wird nicht protokolliert.
- **Seite** Einstellungen → Protokoll, **nur Admins**: Zeitpunkt, Person, Space, Betrifft, Änderung; Filter nach
  Space, Person, Zeitraum (Tage in Berlin); 100 Einträge je Seite (Keyset, „Ältere Einträge“); CSV-Export mit denselben
  Filtern (höchstens 50 000 Zeilen). Texte aus `src/lib/activity-text.ts` (gemeinsam mit der Aufgaben-Aktivität).
- **Aufbewahrung 2 Jahre** (`CHANGE_LOG_RETENTION_DAYS = 730`): alle 6 Stunden löscht der Server ältere Einträge –
  das gilt auch für die Aktivität in der Aufgabe.

## Verworfen
- Eigene Audit-Tabelle neben `activity`: doppelte Schreibstellen; die Aufgaben-Aktivität ist schon das Protokoll.
- Protokoll für alle Mitglieder: Entscheidung des Besitzers – nur Admins.
