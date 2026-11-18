# ADR 014 – Farben pro Person und Dunkelmodus pro Gerät

**Datum:** 2026-11-18 · **Status:** angenommen (Wunsch des Besitzers, Vorbild emuchat)

## Entscheidung
- **Hell/Dunkel/System pro Gerät:** Cookie `theme`, im Browser gesetzt; das Root-Layout setzt daraus
  `<html data-theme>`. Ohne Cookie gilt das Betriebssystem (schon in `globals.css` angelegt).
  Bewusst keine Server Action: Sie baut das Layout noch mit dem alten Cookie neu auf und nimmt den Wechsel zurück.
- **Farben:** vier wählbare Farben (Akzent, Workspace-Leiste, Seitenleiste, Hintergrund), Vorlagen Emu (Standard),
  Ozean, Wald, Graphit. Alle übrigen Tokens leitet `deriveTheme()` (`src/lib/theme.ts`) für hell **und** dunkel ab;
  Text- und Akzentfarben werden so lange abgedunkelt bzw. aufgehellt, bis sie WCAG AA (≥ 4,5:1) erreichen –
  getestet mit absichtlich schlechten Kombinationen. Status- und Prioritätsfarben ändern sich nie.
- **Speicherung:** `user_pref.theme_colors` (eigene Farben, pro Workspace) und `workspace.theme_colors`
  (Standard, nur Admins). Gilt: eigene → Workspace-Standard → Emu. Das Workspace-Layout gibt nur bei Abweichung
  von Emu ein `<style>` mit denselben Selektoren wie `globals.css` aus; nur geprüfte Hex-Werte gelangen hinein.

## Verworfen
- **Alle Tokens frei wählbar:** zu viele Wege zu unlesbarem Text.
- **Modus pro Konto statt pro Gerät:** Dunkel am Laptop abends, hell im Büro – emuchat macht es pro Gerät.
