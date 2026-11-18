# ADR 012 – Anhänge als Dateien auf der Platte (statt nur kleine Bilder in Postgres)

**Datum:** 2026-11-18 · **Status:** angenommen (Len: „ja“ zu Block 3, Vorbereitung ClickUp-Umzug) · ersetzt ADR 002 für neue Anhänge

## Kontext
ADR 002 erlaubte nur WebP/JPEG/PNG bis 100 KB, gespeichert als `bytea`. Der ClickUp-Export von brandnooz hat
5.939 Anhänge (png, jpg, pdf, docx, xlsx, mp4 …), geschätzt 5–15 GB, bis zu 67 an einer Aufgabe. In Postgres
würde jeder tägliche Dump so groß; 14 Tage Aufbewahrung sprengen die 75-GB-Platte.

## Entscheidung
- **Speicher:** Dateien unter `FILES_DIR/<workspaceId>/<key>` (Docker: Volume `files` → `/data/files`),
  `src/lib/file-store.ts`. Der Upload wird als roher Body gestreamt (`X-File-Name`), mit Größenlimit
  abgebrochen, erst in `.incoming/` geschrieben und **in der Transaktion als letzter Schritt** an seinen Platz
  verschoben. `attachment.data` ist bei neuen Anhängen `null`; alte Bilder bleiben in Postgres und lesbar.
- **Grenzen** (`src/lib/limits.ts`, doppelt in DB-Check/Trigger, Migration `0023`): 50 MB pro Datei,
  100 Anhänge pro Ticket. Unter 2 GB freiem Speicher lehnt der Server Uploads ab (`disk_full`).
- **Typen** (`src/lib/file-types.ts`): Rasterbilder (PNG/JPEG/WebP/GIF) per Magic Bytes erkannt und als
  Vorschau gezeigt; ein Bild-Name ohne Bild-Bytes wird abgelehnt. Andere Dateien nur mit erlaubter Endung,
  Content-Type aus der Endung, nie aus dem Header des Browsers. Programme und Skripte (MZ, ELF, Mach-O, `#!`)
  werden unabhängig vom Namen abgelehnt.
- **Auslieferung:** nur an Mitglieder; Vorschaubilder `inline`, alles andere `attachment`; immer
  `nosniff` und `Content-Security-Policy: sandbox`.
- **Löschen:** Anhang löschen entfernt die Datei nach dem Commit. Tickets/Projekte/Workspaces löschen ihre
  Zeilen per Cascade; die Dateien räumt alle 6 Stunden `sweepAttachmentFiles()` weg (nur älter als 1 Stunde).
- **Sicherung:** `backup.sh` spiegelt die Dateien per `rsync --link-dest` nach `$BACKUP_DIR/files`
  (Hardlinks, kein zusätzlicher Platz). Gelöschte Dateien bleiben dort `KEEP_DAYS` Tage (erkennbar am
  Linkzähler 1, ctime = Löschzeitpunkt). Die Kopie auf die Storage Box nimmt den Ordner mit. `restore.sh`
  holt fehlende Dateien aus dem Spiegel zurück.
- **Export:** alte Bilder weiter als Base64; Dateien mit `download`-Pfad (sonst würde die JSON-Datei GB groß).

## Verworfen
- **Größere Dateien in Postgres:** Dumps und Aufbewahrung wachsen mit jeder Datei, Speicher pro Tag ×14.
- **S3 / Hetzner Object Storage:** zweiter Dienst mit Zugangsdaten und Kosten; bei einem Server mit 70 GB
  freiem Platz nicht nötig. Der Umstieg betrifft später nur `src/lib/file-store.ts`.
- **Bilder im Browser verkleinern (bisher):** ändert Originale (Druckdaten, Screenshots); entfällt.
- **Blockliste statt Erlaubnisliste für Endungen:** unbekannte Typen würden durchrutschen.
