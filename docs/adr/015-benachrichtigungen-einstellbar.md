# ADR 015 – Benachrichtigungen einstellbar: E-Mail sofort/täglich/aus, Desktop, Ruhezeit

**Datum:** 2026-11-18 · **Status:** angenommen (Wunsch des Besitzers)

## Entscheidung
- `user_pref.email_notifications` (`instant` | `daily` | `off`, Standard `daily`) ersetzt `email_digest`;
  Migration `0025` übernimmt „Digest aus“ als `off`.
- **Sofort:** `runInstantMails()` (alle 2 Minuten im Prozess-Scheduler) schickt ungelesene Benachrichtigungen, die
  älter als 2 Minuten sind, in **einer** Mail pro Person und Workspace. Jede wird vorher mit `notification.emailed_at`
  beansprucht – nie doppelt. Wer in der Zeit in PPM liest, bekommt keine Mail.
- **Täglich:** wie bisher (7 Uhr). Beide Mails verlinken auf Einstellungen → Benachrichtigungen.
- **Desktop:** `user_pref.desktop_notifications`; der Browser fragt einmal um Erlaubnis. Solange PPM in einem Tab
  offen ist, fragt `DesktopNotifier` minütlich `/api/w/…/notifications/recent`; Klick öffnet das Ticket.
- **Ruhezeit:** `quiet_start`/`quiet_end` (HH:MM, auch über Mitternacht) in der Zeitzone der Person; keine
  Sofort-Mails und Desktop-Meldungen in dieser Zeit, sie kommen danach.

## Verworfen
- **Web Push (Service Worker, VAPID):** Meldungen auch bei geschlossenem Tab, aber eigener Push-Dienst,
  Schlüsselverwaltung und Datenschutzprüfung – später möglich.
- **Eine Mail pro Ereignis:** Mailflut bei aktiven Tickets.
