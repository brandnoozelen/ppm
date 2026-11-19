# ADR 016 – Begriffe wie in ClickUp: Space, Ordner, Liste, Aufgabe

**Datum:** 2026-11-19 · **Status:** angenommen (Wunsch des Besitzers)

## Kontext
PPM löst ClickUp ab. Alle Kolleginnen und Kollegen kennen die ClickUp-Begriffe; heißen die Dinge in PPM anders,
finden sie sich nicht zurecht. ClickUp ordnet so: Workspace → **Space** → **Ordner** (optional) → **Liste** →
**Aufgabe** → **Unteraufgabe**, dazu **Checklisten**, **Tags** und **benutzerdefinierte Felder**.

## Entscheidung
- **Projekt heißt in der Oberfläche „Space“.** Ein PPM-Projekt hat schon alles, was ein ClickUp-Space hat: Farbe,
  Icon, eigene Status und ein Kürzel für die Aufgaben-IDs (ClickUp: „benutzerdefinierte Aufgaben-IDs“ je Space).
- **Ticket heißt „Aufgabe“**, der Key „Aufgaben-ID“ (MKT-12 bleibt). Unteraufgabe und Checkliste heißen schon so.
  Die Typen Epic/Story bleiben als Aufgabentypen.
- **Die bisherigen Ordner der Seitenleiste heißen „Gruppe“.** Sie fassen Spaces zusammen – das gibt es in ClickUp
  nicht. Der Name „Ordner“ bleibt frei für die ClickUp-Ordner, die als eigene Ebene **innerhalb** eines Space
  kommen (mit Listen darin, Listen auch direkt im Space).
- Englisch entsprechend: space, task, group. Nur die Texte ändern sich; Code, Tabellen, URLs (`/p/MKT`), API und
  MCP-Toolnamen behalten `project`/`ticket`, damit bestehende Links, Tokens und Claude-Einrichtungen weiterlaufen.
  Die MCP-Beschreibungen sprechen von Space und Aufgabe.
- CSV-Export: Spalten „ID“, „Space“, „Tags“ statt „Key“, „Projekt“, „Labels“.
- Öffentliche Seiten von inhouseticket.com (Landingpage, Umzugsanleitung, Rechtstexte) bleiben unverändert.

## Folgen
- Abbildung beim ClickUp-Umzug: Space → Space, Ordner → Ordner, Liste → Liste, Aufgabe → Aufgabe. Die frühere Idee
  „Space → PPM-Ordner, ClickUp-Ordner → Projekt“ ist damit verworfen.
- Benutzerdefinierte Felder hängen am Space (so legt ClickUp sie bei brandnooz fast überall an) oder gelten für alle.
