# ClickUp-kompatible Schnittstelle – Anleitung für das B2B-Portal

PPM beantwortet die ClickUp-API-Aufrufe, die das B2B-Portal heute an `api.clickup.com` schickt
(`app/services/click_up/helper_services/`). Am Portal ändern sich nur **zwei Einstellungen** – der Code
bleibt, wie er ist.

## 1 Was am Portal umgestellt wird

| Einstellung | bisher (ClickUp) | neu (PPM) |
|---|---|---|
| Basis-URL (`ConnectionService`) | `https://api.clickup.com/api/v2/` | `https://ppm.brandnooz.de/api/clickup/v2/` |
| `CLICKUP_API_KEY` | ClickUp-Token `pk_…` | PPM-API-Token `iht_…` (siehe 2) |
| `CLICKUP_TEAM_ID` | `9006088617` | **bleibt** `9006088617` |

Der Token geht wie bisher roh im Header `Authorization` mit (ein vorangestelltes `Bearer` stört nicht).
Antworten und Fehler haben ClickUps Form (`{ "err": "…", "ECODE": "…" }`, 401/404/400), die bestehende
Fehlerbehandlung (3 Versuche, 60 s Pause) passt also.

## 2 Token anlegen (einmalig, in PPM)

1. Ein eigenes Konto für das Portal registrieren, z. B. **B2B Cockpit** mit einer brandnooz-Adresse
   (`b2b-cockpit@brandnooz.de` o. ä. – nur brandnooz.de/niceria.de sind erlaubt). Alles, was das Portal
   ändert, steht im Änderungsprotokoll unter diesem Namen.
2. Den Admin das Konto in den Workspace einladen lassen (Rolle „Mitglied“ reicht).
3. Als B2B Cockpit anmelden → **Einstellungen → Claude → Neues Token**, Name „B2B Portal“, kein Ablaufdatum.
   Der Token (`iht_…`) wird **nur einmal** angezeigt → direkt in die Portal-Konfiguration (Secret Manager in
   Google Cloud) übernehmen. Widerrufen geht jederzeit an derselben Stelle.

## 3 Was PPM beantwortet

| Portal-Dienst | Aufruf | PPM |
|---|---|---|
| FetchManagerIdService | `GET team` | Mitglieder des Workspace mit E-Mail; `id` = alte ClickUp-Nutzer-ID, wo bekannt, sonst PPM-ID |
| FetchFolderIdService | `GET team/{team_id}/space`, `GET space/{id}/folder` | Spaces und ihre Ordner (Box-Ordner) mit Listen |
| FetchListIdInFolderService | `GET folder/{id}/list` | Listen des Ordners |
| FetchTaskIdInListService | `GET list/{id}/task?subtasks=false` | Aufgaben der Liste, 100 je Seite (`page`), erledigte nur mit `include_closed=true` – wie ClickUp |
| TaskService#create_task | `POST list/{id}/task` | legt die Aufgabe an: `name`, `description`/`markdown_content`, `assignees` (Nutzer-IDs), `status` (Name), `priority` (1–4), `due_date`/`start_date` (ms), `tags`, `parent`, `custom_fields: [{ id, value }]` |
| TaskService#update_task | `PUT task/{id}` | ändert dieselben Felder; Personen als `{ add: [], rem: [] }` |
| TaskService#delete_task | `DELETE task/{id}` | löscht die Aufgabe (mit Unteraufgaben), Antwort `{}` |
| TaskService#fetch_task / CustomFieldsService | `GET task/{id}` | ganze Aufgabe inkl. `custom_fields` (Name, `id`, Typ, Optionen, Wert) |
| SetCustomFieldService | `POST task/{id}/field/{field_id}` mit `{ "value": … }` | setzt das Feld; Antwort `{}` |

Zusätzlich: `GET space/{id}`, `GET space/{id}/list`, `GET folder/{id}`, `GET list/{id}`, `GET list/{id}/field`,
`DELETE task/{id}/field/{field_id}`. Alles andere antwortet 404 `APP_001`.

**IDs:** Was aus ClickUp übernommen wurde, behält seine **alte ClickUp-ID** (Ordner, Listen, Aufgaben,
Felder, Nutzer). Im Portal gespeicherte IDs funktionieren also weiter. Neu in PPM angelegte Dinge haben
PPM-IDs (UUID). Aufgaben findet PPM außerdem über ihren Schlüssel (z. B. `TB-12`, in `custom_id`).

**Feldwerte:** Dropdown als Options-ID, Position (0, 1, …) oder Name; Labels als Liste; Datum in ms; Zahl/Währung
als Zahl; Checkbox `true`; Personen als `{ add, rem }`. Ein Wert, der nicht passt (z. B. unbekannte Option),
wird mit 400 abgelehnt – beim Anlegen entsteht dann keine Aufgabe.

**Unterschiede zu ClickUp, die das Portal nicht betreffen:** Status heißen wie in PPM (Groß-/Kleinschreibung
egal); eine Unter-Unteraufgabe hängt unter der obersten Aufgabe (PPM kennt eine Unteraufgaben-Ebene);
höchstens 300 Anfragen pro Minute und Token.

## 4 Reihenfolge beim Umzug

1. **Probelauf:** Portal-Kopie (Staging) auf PPM umstellen, nachdem die ClickUp-Daten importiert sind; eine
   Box durchspielen (Ordner finden, Hersteller-Aufgaben anlegen/ändern, Felder setzen, löschen).
2. **Umzug:** ClickUp-Import abschließen → Portal-Einstellungen aus Abschnitt 1 umstellen → Portal neu
   starten. Ab dann schreibt das Portal nur noch in PPM.
3. ClickUp-Token des Portals in ClickUp widerrufen.
