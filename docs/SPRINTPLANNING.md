# inhouseticket.com – Sprintplanung

**Rhythmus:** 1-Wochen-Sprints (Solo + Claude Code). 
**Ziel:** MVP live nach **Sprint 9** (~10 Wochen), MCP inklusive.
Jede Story erfüllt die Definition of Done aus `CLAUDE.md`.

Legende: `[ ]` offen · `[x]` erledigt · **P** = Priorität (1 hoch)

---

## Sprint 0 – Fundament
**Ziel:** Repo läuft lokal, CI grün, Schema steht.
- [x] Next.js + TS strict + Tailwind + pnpm
- [x] docker-compose (Postgres 16), `.env.example`
- [x] Drizzle + komplettes Schema + erste Migration
- [x] `limits.ts`, `freemail.ts` + Tests
- [x] Design-Tokens (Light/Dark) als CSS-Variablen, Fonts
- [x] UI-Primitives: Button, Input, Badge, Avatar, Dropdown, Tooltip, Toast
- [x] GitHub Actions (lint, typecheck, test), Dockerfile

## Sprint 1 – Auth & Workspace
**Ziel:** Mit Firmen-Mail registrieren, Workspace entsteht.
- [x] P1 Magic-Link-Login (Better Auth), E-Mail-Versand per SMTP über mittwald (entschieden 2026-10-03; lokal Mailpit)
- [x] P1 Freemail-Blockade mit freundlicher Fehlermeldung
- [x] P1 Workspace-Anlage über Domain, Owner-Rolle
- [x] P1 Einladungen per E-Mail, Auto-Join-Option (Default aus)
- [x] P1 User-Limit 100 (DB-Trigger + UI-Hinweis ab 90)
- [x] P2 Rollen Owner/Admin/Member, `requireMember()`-Helper
- [x] P2 Onboarding-Flow (Workspace-Name, Farbe, erstes Projekt) – abgelöst durch den Onboarding-Wizard (`docs/ONBOARDING.md`, Phase B):
- [x] P1 Route `src/app/(app)/onboarding/` mit Wizard-Shell: Modal-Karte, Fortschritt, Zurück/Weiter, Enter, Überspringen
- [x] P1 Schritt 1 Profil (Name-Vorbelegung aus E-Mail, Zeitzone via `Intl`)
- [x] P1 Schritt 2 Workspace (Name aus Domain, Farbe, Auto-Join)
- [x] P1 Schritt 6 Einladen (Chips, Paste-Parser, Freemail/extern/Duplikat, Limit 100)
- [x] P2 Schritt 5 Zwei kurze Fragen + Tabelle `onboarding_answer`
- [x] P2 Fortsetzbarkeit (`onboarding_step`), Redirect-Guard: nicht onboardete User → `/onboarding`
- [x] P2 Beitretende-Flow (Profil + Ansicht)
- [x] Tests: Unit (Name-Parser, Paste-Parser, Domain→Name), E2E Owner-Happy-Path, E2E Beitritt

## Sprint 2 – App-Shell & Explorer
**Ziel:** Navigation steht, Projekte anlegbar.
- [x] P1 Layout: Sidebar, Topbar, Content, Slide-Over-Container
- [x] P1 Explorer: Ordner → Projekte, auf/zuklappen, komplett einklappbar (`Cmd+B`)
- [x] P1 Projekt CRUD: Name, Key, Farbe (12er-Palette), Icon, Archivieren
- [x] P2 Ordner CRUD, Drag & Drop Sortierung
- [x] P2 Favoriten, User-Prefs persistieren
- [x] P2 Standard-Status je Projekt anlegen, Status editierbar

## Sprint 3 – Tickets & Listenansicht
**Ziel:** Tickets anlegen, bearbeiten, in Liste sehen.
- [x] P1 Ticket anlegen (Titel 500, Beschreibung 5000, Zähler sichtbar)
- [x] P1 Ticket-Keys `KEY-123` (atomar hochzählen)
- [x] P1 Priorität, Person, Enddatum, Status
- [x] P1 Listenansicht: Gruppierung, Sortierung, Inline-Edit, Optimistic Updates
- [x] P1 Slide-Over-Detailansicht, `Esc`, `↑/↓`
- [x] P2 Labels
- [x] P2 Mehrfachauswahl + Bulk-Aktionen
- [x] P2 Aktivitätslog
- Listen-Ergänzungen (`docs/ONBOARDING.md` Abschnitt 4):
  - [x] P2 „+ Ticket hinzufügen“-Zeile am Ende jeder Gruppe (legt Ticket mit diesem Status an)
  - [x] P2 Schalter „Erledigte anzeigen“ (Default aus)
  - [x] P2 Kommentar-Zähler als Spalte
  - [x] P3 Schalter „Unteraufgaben anzeigen“ (aufklappbar unter dem Ticket)
  - [x] P3 Spalten ein-/ausblenden (pro User in `user_pref`)
  - [x] P3 „+ Neuer Status“ am Listenende (nur Admin/Owner)

## Sprint 3b – Geschlossene Beta live (entschieden 2026-10-04)
**Ziel:** inhouseticket.com läuft, nur für freigegebene Firmen-Domains.
- [x] P1 Deploy-Pipeline: GitHub Actions baut Image (GHCR), mittwald-Stack auf dem Space-Server (App + Postgres), Migrationen
- [x] P1 vHost `inhouseticket.com` (+ `www` → 301), Let's Encrypt
- [x] P1 SMTP über `no-reply@inhouseticket.com` (Passwort trägt Len in mittwald ein), Reply-To `hello@`
- [x] P1 Beta-Freigabeliste für Domains (Registrierung nur für gelistete Domains), `noindex`
- [x] P1 Schlanke Seiten Impressum + Datenschutz (Inhalte von Len freigegeben)
- [x] ~~P2 Automatisches Deploy nach grüner CI auf `main`~~ – entschieden (Len, 2026-10-05): ausgerollt wird bewusst per Befehl (`scripts/deploy.sh`, prüft CI-Status und Health von außen)
- [x] P2 Bundle-Budget automatisch prüfen (Produktions-Build, ≤ 200 KB gz pro Seite) – `scripts/check-bundle-budget.mjs`, CI-Schritt nach `pnpm build`

## Sprint 4 – Kanban
**Ziel:** Board mit flüssigem Drag & Drop.
- [x] P1 Board mit Spalten = Status (dnd-kit)
- [x] P1 Fractional Indexing für Sortierung
- [x] P1 Karte: Key, Titel, Priorität, Avatar, Fälligkeit (Unteraufgaben-Fortschritt folgt mit Sprint 5)
- [x] P2 WIP-Limit je Spalte (visuelle Warnung)
- [x] P2 Schnell-Anlage direkt in Spalte
- [x] P3 Konfetti bei „Erledigt“ (abschaltbar)

## Sprint 5 – Unteraufgaben, Anhänge, Kommentare
**Ziel:** Ticket ist inhaltlich vollständig.
- [x] P1 Unteraufgaben (max. 5, eine Ebene) + Trigger-Absicherung, Fortschritt `3/5` auf Board-Karten
- [x] P1 Anhänge: WebP/JPEG/PNG, ≤ 100 KB, Magic-Byte-Check, Speicherung in Postgres (ADR 002), max. 20 pro Ticket
- [x] P1 Client-Auto-Kompression zu WebP < 100 KB
- [x] P2 Bildvorschau/Lightbox
- [x] P2 Kommentare mit @Erwähnung
- [x] P2 Leichtes Markdown in Beschreibung/Kommentaren
- Onboarding-Wizard Phase C (`docs/ONBOARDING.md`) – Vorlagen + Startansicht:
  - [x] P1 Schritt 3 Team-Bereich + `src/lib/onboarding/templates.ts`
  - [x] P1 Anlage in **einer Transaktion**: Projekt, Status, Labels, Tutorial-Tickets inkl. Unteraufgaben
  - [x] P1 Schritt 4 Startansicht → `user_pref.default_view`, Projektlink öffnet diese Ansicht
  - [x] P2 Banner „Einrichtung fertigstellen“ bei abgebrochenem Wizard
  - [x] P2 Listen-Ergänzungen (Sprint 3, `docs/ONBOARDING.md` Abschnitt 4)
  - [x] Tests: jede Vorlage erzeugt gültige Daten (Limits, max. 5 Unteraufgaben), E2E Board/Liste-Wahl

## Sprint 6 – Speed-Features & Meine Aufgaben
**Ziel:** Power-User lieben es.
- [x] P1 Command Palette (`Cmd+K`)
- [x] P1 Tastenkürzel + Hilfe-Overlay (`?`)
- [x] P1 „Meine Aufgaben“ projektübergreifend
- [x] P2 Quick-Add-Parser (`@person !prio ^datum`)
- [x] P2 Filterleiste + gespeicherte Views
- [x] P2 Volltextsuche (tsvector)

## Sprint 7 – Dashboard & Benachrichtigungen
**Ziel:** Überblick über Auslastung.
- [x] P1 Auslastung pro User (gewichtet nach Priorität), Überlast-Ampel
- [x] P1 Überfällige Tickets pro User/Projekt
- [x] P1 Projekt-Gesundheit
- [x] P2 Durchsatz (8 Wochen), Fälligkeits-Heatmap 14 Tage
- [x] P2 Kacheln klickbar → gefilterte Liste
- [x] P2 In-App-Inbox + täglicher E-Mail-Digest
- [x] P3 Realtime: vorerst Polling alle 30 s bei sichtbarem Tab (SSE zurückgestellt, Backlog)

## Sprint 8 – API & MCP-Server
**Ziel:** Claude kann mit inhouseticket arbeiten.
- [x] P1 Persönliche API-Tokens (erstellen, widerrufen, gehasht; einmalig angezeigt, max. 10 aktive pro Person)
- [x] P1 MCP-Endpunkt `/mcp` (Streamable HTTP, zustandslos, JSON; Bearer-Token)
- [x] P1 Tools: `list_projects`, `search_tickets`, `get_ticket`, `create_ticket`, `update_ticket` (Präfix `inhouseticket_`)
- [x] P2 Tools: `add_comment`, `toggle_subtask`, `get_workload`, `list_members`
- [x] P2 Rate-Limits (120 Anfragen/min pro Token, im Speicher – reicht für einen Container), Aktivitätslog „via Claude“
- [x] P2 Seite „Mit Claude verbinden“ (Token, Config-Snippets für Claude Code und Claude Desktop, Beispiele)
- [x] P3 OAuth 2.1 für den Connector in claude.ai (2026-10-05): `@better-auth/oauth-provider`, dynamische Client-Registrierung, PKCE, Magic-Link-Login, Einwilligung mit Workspace-Auswahl, opake Tokens (gehasht), „Verbundene Apps“ mit Trennen

## Sprint 9 – Polish, Recht, Launch
**Ziel:** Live auf inhouseticket.com.
- [ ] P1 Performance-Budget prüfen (JS ≤ 200 KB gz pro Seite, eigener Code ≤ 50 KB, LCP < 1,5 s)
  - [x] JS-Budget automatisch in CI (Stand 2026-10-05: Projektseite 197 KB, übrige App-Seiten 183–186 KB, Login 157 KB)
  - [x] Wörterbuch nach Bereichen aufgeteilt (2026-10-21): Client-Komponenten bündeln nur die Texte, die sie zeigen, statt aller ~18 KB gzip. Eigener Code vorher/nachher: Projektseite 67,5 → 55,5 KB (gesamt 195,4 → 183,3 KB), übrige App-Seiten 51,8–54,4 → 36,9–41,4 KB, Login 43,3 → 27,6 KB, Registrierung 31,5 → 16,4 KB. CI warnt ab 50 KB eigenem Code; die Projektseite liegt darüber, weil „eigen“ dort auch TanStack Query (~7 KB) und Router-Teile von Next.js (~4 KB) zählt
  - [x] LCP von einem EU-Standort messen – 2026-10-05 aus Deutschland, kalter Cache, je 5 Läufe: `/login` Median 168 ms (TTFB 79 ms), `/impressum` 156 ms (TTFB 68 ms)
- [x] P1 Security-Review (Workspace-Scope, Rate-Limits, CSP) – Ergebnis und offene Punkte: `docs/security-review.md`
- [ ] P1 Impressum, Datenschutz, AGB, AVV
  - [x] Impressum, Datenschutz (aktualisiert 2026-10-06: Statistik, KI-Assistenten, Backups, Export)
  - [x] Entwürfe AGB (`/agb`) und AVV (`/avv`, druckbar als PDF) – als Entwurf markiert, nicht verlinkt
  - [x] Rechtliche Prüfung durch Kanzlei (2026-10-10), verlinkt im Footer, im Menü der App und im Onboarding; Entwurfshinweis entfernt, AGB/AVV in der Sitemap
- [x] P1 Deployment EU (Container + managed Postgres + Backups), Domain, SSL – live auf mittwald; Backups: Projekt-Backup täglich + nächtlicher `pg_dump` (docs/betrieb.md) – neues mittwald-Projekt auf dem bestehenden Space-Server, Stack mit App- und Postgres-Container, vHost `inhouseticket.com` → App, SMTP-Zugang no-reply@ in die Umgebung des App-Containers, RAM messen
- [x] P1 Landingpage (Claim, Screenshots, „Kostenlos bis 100 User“, MCP-Highlight) – 2026-10-10: Abschnitt „Kostenlos. Wirklich. Und alles drin.“ mit allem, was jeder Workspace bekommt; Hinweis „Noch in Entwicklung – Ideen an hello@“ statt Beta-Hinweis
- [ ] P2 CSV-Import (generisch, Spalten-Mapping) – passt zum Onboarding-Schritt „Bisher genutzt: Excel/CSV“
- [x] P2 Datenexport CSV/JSON, Workspace löschen – Seite „Daten & Workspace“ (Export für Admins, Löschen nur Owner mit Kürzel-Bestätigung)
- [ ] P2 Mobile-Feinschliff, Dark Mode, Accessibility-Audit
  - [x] Automatischer Audit (axe, WCAG 2.1 A/AA) auf 12 Seiten, hell und dunkel – in CI (`e2e/a11y.spec.ts`); einziger Befund: Diagramm-Balken/-Zellen mit `aria-label` ohne Rolle → `role="img"`
  - [x] Mobile-Feinschliff (2026-10-07): Liste zeigt am Handy Status/Priorität/Person/Fälligkeit unter dem Titel statt abgeschnittener Spalten, Board-Spalten rasten ein, keine Tastatur-Hinweise auf Touch-Geräten; Test ohne seitliches Scrollen
  - [x] Tastatur automatisiert (`e2e/keyboard.spec.ts`): jeder Tab-Stopp auf sechs Seiten mit sichtbarem Fokus, Kernablauf nur per Tastatur; Befund: Schnelleingabe hatte nur einen Farbwechsel als Fokus → Fokusrahmen
  - [ ] Screenreader-Durchgang mit VoiceOver/NVDA (braucht einen Menschen)
- [x] P2 Drag & Drop der Seitenleiste (dnd-kit) erst bei Bedarf laden – Projektseite 197,5 → 182,0 KB, übrige App-Seiten je ~15 KB weniger
- [x] P2 Cookieless Analytics – selbst gezählt (Len, 2026-10-06): Seitenaufrufe pro Tag/Pfad/Herkunft in Postgres, ohne IP und Cookies, App-Pfade ohne Workspace-Namen, Bots ausgefiltert; Anzeige in `/admin`
- [x] P1 Vor dem Launch (2026-10-07): DMARC (`p=none`), Health-Check alle 5 Min. mit Mail-Alarm, Restore-Probe des nächtlichen Dumps, SEO-Schalter `SITE_INDEXABLE` (robots, Sitemap, Vorschaubild, Metadaten; bis zum Launch aus)
- [ ] P1 Zum Launch: `SITE_INDEXABLE=true`, Beta-Liste leeren (Registrierung öffnen), AGB/AVV verlinken, externer Uptime-Check
- [ ] P3 Launch: Product Hunt, LinkedIn, t3n/Gründerszene-Pitch, OMR Reviews (Produktprofil anlegen, erste Bewertungen von Beta-Firmen) – alle Texte und Eckdaten in `docs/launch-kit.md`


## Sprint 10 – Import aus anderen Tools (aufgenommen 2026-10-08)
**Ziel:** Teams ziehen mit ihren Projekten kostenlos aus ClickUp, Jira, Notion und monday.com um –
ohne API-Zugang, nur mit der Export-Datei des alten Tools.

### Backend – Import im Workspace-Bereich
- [x] P1 Seite „Import“ unter Einstellungen (`/settings/data/import`, verlinkt aus „Daten & Workspace“ und der Befehlspalette), nur Admins/Owner
- [x] P1 Ablauf in drei Schritten: Datei hochladen → Vorschau mit Zuordnung → Import bestätigen. Nichts wird
  geschrieben, bevor die Vorschau bestätigt ist; Import in einer Transaktion (ganz oder gar nicht)
- [x] P1 Formate – **nur CSV** (entschieden 2026-10-08). Offen: alle vier mit echten Exportdateien prüfen –
  die Formate sind nach Dokumentation nachgebaut:
  - [x] **Jira** (2026-10-08, `src/lib/import/jira.ts`; englische und deutsche Spaltennamen): CSV-Export einer Filteransicht („Alle Felder“) – Summary, Issue key, Status, Priority, Assignee,
    Due date, Labels, Description, Parent/Sub-tasks, Kommentar-Spalten
  - [x] **ClickUp** (2026-10-08, `src/lib/import/clickup.ts`; Datum als Zeitstempel oder Text, Kommentare/Checklisten
    als JSON, Unteraufgaben jeder Tiefe unter die oberste Aufgabe, bei mehreren Zuständigen die erste Person): CSV-Export des Workspace/einer Liste – Task Name, Status, Priority, Assignees, Due Date,
    Tags, Parent ID, Task Content
  - [x] **Notion** (2026-10-08, `notion.ts`): nur die CSV-Datei aus dem Export „Markdown & CSV“ (ZIP vorher entpacken;
    Seiteninhalte gehen dabei verloren). Spalten frei benannt → übliche deutsche/englische Namen werden erkannt
    (`columns.ts`), die Vorschau zeigt „Erkannte Spalten“; Unterelemente über „Parent item“/„Sub-items“
  - [x] **monday.com** (2026-10-08, `monday.ts`): Board-Export als Excel, in Excel „Speichern unter → CSV UTF-8“;
    Board-Name → Projektname, Gruppen → Labels, Subitem-Zeilen → Unteraufgaben; Updates nicht
- [x] P1 Zuordnung in der Vorschau (Personen per E-Mail **oder Name**, Jira exportiert nur Namen): Status → Projektstatus (nach Kategorie offen/in Arbeit/erledigt),
  Priorität → 4 Stufen, Personen per E-Mail auf Mitglieder (unbekannte bleiben unzugewiesen und werden
  aufgelistet), Labels/Tags → Labels, Fälligkeit, Unteraufgaben, optional Kommentare
- [x] P1 Limits aus `limits.ts` gelten auch beim Import und werden in der Vorschau angezeigt: Titel > 500 und
  Beschreibung > 5000 Zeichen werden gekürzt (markiert), Unteraufgaben max. 5 und eine Ebene (Rest als
  Checkliste in die Beschreibung), Anhänge werden nicht übernommen (100-KB-Grenze, ADR 002) – Hinweis im Ergebnis
- [x] P1 Sicherheit: Upload max. 5 MB, Parsing nur serverseitig, max. 5.000 Tickets pro Import, Rate-Limit pro
  Workspace (60 Vorschauen, 10 Importe pro Stunde), Workspace-Scope wie überall; keine ZIP-Dateien
- [ ] P2 Import-Protokoll: Anzahl übernommen/gekürzt/übersprungen, Download als CSV (Aktivitätslog
  „importiert aus Jira“ am Ticket ist erledigt)
- [ ] P2 Eigene Spaltenzuordnung in der Vorschau (Notion/monday), falls die automatische Erkennung nicht reicht
- [ ] P2 Mehrere Projekte aus einer Datei (Jira-Projekte, ClickUp-Listen, monday-Gruppen) → je ein Projekt
- [ ] P3 Rückgängig: kompletten Import innerhalb von 24 h wieder entfernen
- Entschieden 2026-10-08 (Len): **nur CSV**, keine Abhängigkeit für `.xlsx`/ZIP. monday: „Als CSV speichern“
  erklären; Notion: CSV aus dem ZIP nehmen. Erst nachrüsten, wenn Nutzer danach fragen
- Entschieden 2026-10-08 (Len): Tabelle für Import-Läufe samt ADR erst mit „Rückgängig“ (P3). Bis dahin
  markiert ein Aktivitätseintrag `imported` jedes Ticket („aus Jira importiert (WEB-12)“)

### Frontend – Landingpage und Einstieg
- [x] P1 Abschnitt auf der Landingpage „Kostenlos umziehen“: Projekte aus ClickUp, Jira, Notion und monday.com
  in wenigen Minuten importieren – erst live schalten, wenn der Import funktioniert (2026-10-15: Tool-Namen als
  Sprungmarken auf die Hilfeseite, „Import aus …“ auch in der Liste „Alles drin“)
- [x] P1 Kurzanleitung je Tool (wo finde ich den Export?) – auf der Import-Seite und als öffentliche Hilfeseite
  `/umziehen` (2026-10-15; dieselben Texte aus `de.import.howTo`, dazu Ablauf, was übernommen wird und Grenzen
  aus `limits.ts`/`plan.ts`; in Sitemap und axe-Audit)
- [x] P2 Einstieg „Projekte importieren“ im Onboarding und im leeren Zustand eines neuen Workspace (2026-10-15:
  Häkchen im Onboarding führt nach dem Anlegen auf die Import-Seite; die Übersicht zeigt Admins den Import,
  solange nur das Beispielprojekt existiert)
- [x] P2 FAQ-Eintrag „Kann ich meine Daten mitnehmen?“ (Import und Export) – 2026-10-15: Block „Häufige Fragen“
  am Ende der Landingpage (`<details>`, ohne JavaScript), dazu Kosten, Datenstandort, Anmeldung, Claude
- Hinweis: Tool-Namen dürfen genannt werden; Logos nur gemäß den Markenrichtlinien der Anbieter

## Sprint 11 – Feedback brandnooz nach dem Umzug (aufgenommen 2026-11-27)
**Quelle:** „Feedback PPM Tool“ (18 Folien, Stand 27.11.2026; liegt nicht im Repo). Ziel: Was das Team täglich
in ClickUp nutzt, geht in PPM genauso – zuerst in der Liste und im Aufgaben-Fenster.
**Befund vorab:** Die Felder sind richtig übernommen (Monat/Produktprofil = Dropdown mit Optionen, UVP = Zahl).
„Nicht bearbeitbar“ heißt: Die Listen-Spalten sind bisher nur Anzeige, bearbeitet wird im Aufgaben-Fenster.
**Wichtig bis zum Umstiegstag:** Der ClickUp-Abgleich ist führend. Ändert jemand eine Aufgabe danach in ClickUp,
überschreibt der nächste Abgleich die Werte in PPM.
Schon erledigt (PR #15): Seitenleiste in der Breite ziehbar (Folie 2, 7), Liste passt in die Breite, Liste als Start.

### 11a – Schnelle Korrekturen (S) – erledigt 2026-11-27
- [x] Aufgaben-ID-Spalte ausblendbar, Standard aus (F2)
- [x] Beschreibung direkt unter den Titel (F5)
- [x] Zeile „Timing“ nur noch in Vorlagen-Ordnern, bei Stichtagen mit Folge-Aufgaben oder zum Entfernen eines
  gesetzten Stichtags (F6; sonst wäre die Ordner-Vorlage nicht mehr pflegbar)
- [x] Typ-Auswahl nur Aufgabe/Unteraufgabe (Epic/Story ausblenden, bestehende bleiben); „Unteraufgabe“ fragt
  zuerst nach der übergeordneten Aufgabe – kein Fehler-Toast mehr (F6, F7); Typ-Auswahl neben der Schnelleingabe entfällt
- [x] Auswahl „Weitere Personen“ scrollbar statt abgeschnitten (F6)
- [x] Gruppe „Erledigt“ zeigt die ausgeblendete Anzahl statt 0 (F4)
- [x] Suche im Menü „Spalten“ (F9)
- [x] Checklisten-Punkte in der Liste abhaken (F4)
- [x] Benutzerdefinierte Felder: nur gefüllte anzeigen, „Feld hinzufügen“ für weitere (F7)
- [x] Space-Seite im JS-Budget gehalten (199,6 KB): Spalten-Menü und Sammelaktion-Leiste laden bei Bedarf
- [x] @-Erwähnung zeigt beim Schreiben „@Name“ statt Code-Kürzel (F5)
- [x] Leiste der Sammelaktion immer sichtbar am unteren Rand (F17)
- [x] Unteraufgabe: übergeordnete Aufgabe oben neben der ID verlinkt (F14)
- [x] Tags: Auswahl als Liste mit Häkchen (mehrere), Hinweis „Tags verwalten“ → Einstellungen → Tags (F7)

### 11b – Liste bearbeiten wie in ClickUp (M)
- [x] Felder direkt in der Liste bearbeiten: Dropdown, Mehrfachauswahl, Text, Zahl/Währung, Datum, Häkchen, Person (F3, F10, F11, F12)
- [x] Summe für Zahlen-Spalten je Gruppe (F12)
- [x] Aufgabennamen direkt in der Liste umbenennen (F15)
- [x] Unteraufgaben ein-/ausklappen und direkt unter einer Aufgabe anlegen (F15)
- [x] Aufgaben per Drag & Drop verschieben (Reihenfolge, Status-Gruppe) (F16) – bei Sortierung „Manuell“ und Gruppierung Status/Keine; per Tastatur ↑/↓ am Griff
- [x] Sammelaktionen: Fälligkeit/Start, Felder, Tags, in Liste verschieben, löschen, duplizieren (F17) – Duplikat ohne Checkliste, Kommentare, Anhänge und Unteraufgaben

### 11c – Spalten und Seitenleiste (M)
- [x] Spalten per Drag & Drop anordnen und in der Breite ziehen, pro Person gespeichert (F3, F9) – Griff im Spaltenkopf (Tastatur ←/→), Kante ziehen (Tastatur ←/→); Titel und ID bleiben vorn
- [x] Gewählte Feld-Spalten pro Person und Space merken (heute nur in der Adresse) – `user_pref.list_layout` (Migration 0035)
- [x] Ordner und Listen in der Seitenleiste per Drag & Drop sortieren und zwischen Ordnern verschieben (F2) – innerhalb eines Space; Sortierschlüssel byteweise (Migration 0036)

### 11d – Aufgaben-Aktionen und Text (M–L)
- [x] Menü „…“ im Aufgaben-Fenster: Duplizieren, Löschen, Verschieben in andere Liste/anderen Space (F13) – neue Nummer im Ziel-Space, Unteraufgaben ziehen mit, Status nach Namen, Timing-Verknüpfungen entfallen
- [x] Formatierung für Beschreibung und Kommentare: fett, kursiv, unterstrichen, durchgestrichen, Code, Listen,
  Link, Überschrift – als Leiste über dem Textfeld, gespeichert als Markdown (kein schwerer Editor, Regel 4) (F5)
- [x] Uhrzeit bei Fälligkeit (F10) – `ticket.due_time` (Migration 0037); der ClickUp-Abgleich überträgt keine Uhrzeit
- [x] Typ „Meilenstein“ (F6) – Regeln wie Aufgabe (Migration 0038)

### 11e – Kommentare und Inbox (M–L)
- [x] Im Kommentar-Thread antworten (F6) – eine Ebene, Benachrichtigung „Antwort“ (Migration 0039)
- [x] Emoji-Reaktionen und Emoji-Auswahl (F8) – feste Auswahl von 8 Reaktionen, 32 Emoji fürs Textfeld (Migration 0039)
- [x] Anhänge an Kommentaren (F8) – zugleich Dateien der Aufgabe (Migration 0040)
- [x] Inbox: Filter (Erwähnungen, Mir zugewiesen, Ungelesen), als ungelesen markieren (F18)
- [x] Benachrichtigungen pro Ereignis ein/aus, „Später erinnern“ (F18) – Trigger verwirft ausgeschaltete Arten beim Anlegen (Migration 0041)

### Entscheidungen 27.11.2026 (Len)
- „Story“ (F6): bleibt ausgeblendet (Auswahl: Aufgabe, Unteraufgabe, Meilenstein); vorhandene Storys bleiben lesbar
- „Hinzufügen zu“ und „Zusammenführen“ (F13, F17): werden gebraucht → Sprint 12

## Sprint 12 – Hinzufügen zu und Zusammenführen (geplant ab 28.11.2026)
- [x] „Hinzufügen zu“: eine Aufgabe zusätzlich in weiteren Listen (bleibt eine Aufgabe, wie ClickUp „Tasks in Multiple Lists“);
  im „…“-Menü und als Sammel-Aktion; Listenansicht und Zähler der Seitenleiste berücksichtigen die zusätzlichen Listen
- [x] „Zusammenführen“: mehrere Aufgaben in eine Ziel-Aufgabe – Kommentare, Dateien, Checkliste, Unteraufgaben, Tags,
  Personen wandern mit, Beschreibungen werden angehängt, die übrigen Aufgaben werden gelöscht (Aktivität vermerkt es);
  im „…“-Menü und als Sammel-Aktion
- ClickUp-Abgleich bleibt unverändert (nur ClickUp → PPM)
- Umgesetzt 28.11.: Tabelle `ticket_list_link` (Migration 0042, nur Listen desselben Space), „Auch in“ im Aufgabenfenster, „…“ → „Zusammenführen …“, Sammel-Aktionen „Zu Liste hinzufügen“ und „Zusammenführen“; Grenzen (Checkliste, Dateien, Personen, Beschreibung) werden vor dem Zusammenführen geprüft
- [x] Typ-Symbol „Aufgabe“ (leeres Quadrat) sah in der Liste wie ein zweites Kästchen aus: in Liste/Board kein Symbol für normale Aufgaben, Unteraufgabe als Pfeil ↳

### Offen bei Len
- 78 Aufgaben „Ramadan AK 2027“ (Space Adventskalender 2026, A2-3394 … A2-3468, A2-3520, A2-3532, A2-3533): in PPM vorhanden,
  in ClickUp gelöscht (404). 71 haben einen gleichnamigen Zwilling, der noch existiert (vermutlich doppelt aus Vorlage angelegt
  und Kopie gelöscht). Entscheidung: in PPM löschen (Doppelungen) oder in ClickUp aus dem Papierkorb holen (30 Tage)

---

## Sprint 13 – Inbox wie ClickUp (30.11.2026)
Feedback Len mit Screenshot ClickUp-Posteingang: „genauso umsetzen“.
- [x] Reiter Primär (Zuweisungen, Erwähnungen, Antworten, Fälligkeit) / Andere (Statuswechsel) / Später (Erinnerungen) / Gelöscht
- [x] Oben: Filter (nur ungelesene, Art), Zahnrad → Benachrichtigungen einstellen, „Alles löschen“
- [x] Abschnitte Heute / Gestern / Letzte 7 Tage / Älter (Zeitzone der Person)
- [x] Eine Zeile pro Aufgabe: Status-Punkt, Titel, Person, was passiert ist (bei Erwähnung/Antwort der Kommentar), Priorität ab Hoch, Uhrzeit/Datum, ungelesen-Punkt
- [x] Beim Überfahren/Fokus: gelesen/ungelesen, später erinnern, „Löschen“ (→ Gelöscht, mit Rückgängig; dort „Wiederherstellen“)
- Migration 0043 (`notification.cleared_at`); Erwähnungen/Antworten merken sich ab jetzt den Kommentar (`payload.commentId`). ClickUp-Abgleich unberührt.

### Tageszusammenfassung wie ClickUp (30.11.2026)
Feedback Len mit Screenshot der ClickUp-„Daily Summary“.
- [x] Betreff „Tageszusammenfassung | Workspace“; oben Heute fällig / Morgen / Überfällig (Zahlen)
- [x] Abschnitte „Heute fällig“ und „Überfällig“ (je höchstens 10, dann „+ n weitere“ → Meine Aufgaben): Status-Label in Statusfarbe, Pfad Space › Ordner › **Liste**, Titel als Link, Personen (2 + „+n“)
- [x] Darunter die Neuigkeiten der letzten 24 Stunden wie bisher
- [x] Kommt um 7 Uhr an alle mit „Einmal täglich“, sobald etwas heute fällig/überfällig ist oder es Neuigkeiten gibt (vorher nur bei Neuigkeiten); erledigte Aufgaben, archivierte und fremde persönliche Spaces bleiben draußen
- Keine Migration; `src/lib/daily-summary.ts` (Aufbau), `src/lib/digest.ts` (Abfragen)

### Aussehen wie ClickUp und Spalten aus ClickUp (01.12.2026)
Feedback Len mit Screenshots (Liste „Kundenabstimmung“ in PPM und ClickUp, ClickUp-Seitenleiste).
- [x] Space-Icons: farbiges Quadrat mit Anfangsbuchstaben (oder eigenem Icon) statt Punkt – Seitenleiste, Kopf, Übersicht, Dashboard, eingeklappte Leiste
- [x] Status als Symbol vor dem Titel (leerer Ring / halb / Haken), Klick ändert den Status; Gruppenkopf mit Symbol; Status-Spalte nur noch, wenn die Ansicht sie hat
- [x] Personen-Spalte nur Avatare (Name beim Überfahren), weitere Personen als Stapel
- [x] Dropdown- und Label-Felder als Farbflächen, Zahlen rechtsbündig; „Berechnen“ unter jeder Feldspalte (Summe bzw. „n von m“ ausgefüllt, pro Person gemerkt)
- [x] Spalten aus ClickUp: der Abgleich liest die Listenansicht jeder Liste und jedes Space (`GET /list|space/{id}/view`, einmal am Tag, 2 Min. pro Lauf) → `task_list.view_columns` / `project.view_columns`; gilt für alle, wer etwas ändert, bekommt eigene Spalten für diese Liste (`user_pref.list_layout.views`)
- Titel mindestens 26rem breit, bei vielen Spalten scrollt die Tabelle seitlich; Parser der Schnelleingabe lädt beim ersten Fokus (JS-Budget)
- Migration 0044 (`view_columns`, Default `list_layout`)

## Backlog (nach MVP)
- Ticket-Vorlagen
- Wiederkehrende Tickets
- Abhängigkeiten (blockiert durch)
- Kalenderansicht
- Intake-Formular → Ticket (ohne Account)
- Slack/Teams-Benachrichtigungen
- SSO (Google Workspace / Microsoft Entra) als möglicher Pro-Plan
- Subdomain pro Workspace (`firma.inhouseticket.com`) als mögliche Pro-Option – braucht Wildcard-DNS/-Zertifikat
- Englische UI
- Realtime per Server-Sent Events statt 30-s-Polling
- Import-Assistent Jira/Trello/Asana (über den CSV-Import hinaus)
- iCal-Feed „Meine Fälligkeiten“
- Internes Dashboard: Onboarding-Auswertung (nur aggregiert, `onboarding_answer`)
- Tool-Verbindungen (Kalender, Slack/Teams) – bewusst nicht im Onboarding-Wizard

## Risiken
| Risiko | Gegenmaßnahme |
|---|---|
| Spam-Workspaces | Firmen-Domain-Pflicht, Rate-Limit Registrierung, Disposable-Domain-Liste |
| Kosten bei „kostenlos“ | 100-KB-Limit, Bild-Storage minimal, Postgres effizient |
| Feature Creep | Backlog statt Sprint, Minimalismus-Check pro Story |
| Datenleck zwischen Workspaces | `requireMember()`, Security-Review-Prompt, E2E-Tests mit 2 Workspaces |
