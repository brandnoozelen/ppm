# ADR 013 – Workspace-Leiste und eigenes Profil

**Datum:** 2026-11-18 · **Status:** angenommen (Wunsch des Besitzers, Vorbild emuchat)

## Entscheidung
- Schmale dunkle **Leiste ganz links** (`src/components/shell/rail.tsx`, Token `--rail`): oben der Workspace
  (Kürzel, Link zur Übersicht), unten das **Zahnrad** mit dem persönlichen Menü (Profil, Sicherheit,
  Einstellungen, Mitglieder, Claude, Workspace wechseln, Konfetti, Tastenkürzel, Abmelden, Rechtliches) und das
  **Profilbild** (Link zum Profil). Auf dem Handy ist die Leiste aus, dasselbe Menü sitzt hinter dem Avatar oben.
- **Profil** (`/settings/profile`): Name und Profilbild. Gespeichert über `auth.api.updateUser`, damit der
  zwischengespeicherte Sitzungs-Cookie sofort den neuen Stand zeigt.
- **Profilbild:** PNG/JPEG/WebP/GIF bis 5 MB, per Magic Bytes geprüft, im Dateispeicher unter
  `FILES_DIR/avatars/<key>`; `user.image` = `/api/avatars/<key>`. Ausgeliefert nur an angemeldete Personen und nur,
  solange jemand das Bild nutzt; beim Wechsel/Entfernen wird die alte Datei gelöscht. Hochladen in zwei Schritten
  (Route nimmt den rohen Body, Server Action setzt es), damit der Cookie in der Action erneuert wird.
- „Konto“ heißt jetzt „Sicherheit“ (Passwort, Verbindungen).

## Verworfen
- **Profilbild in Postgres:** wie bei Anhängen (ADR 012) würde jedes Backup wachsen.
- **Externe Bild-URLs:** Tracking und kaputte Links; nur eigene Bilder.
