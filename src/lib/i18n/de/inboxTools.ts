// Inbox filters and actions (Sprint 11e) – apart from ./inbox.ts, which every page loads for the
// sidebar badge, so these strings stay out of the other pages' JS.
export default {
  filters: "Filter",
  onlyUnread: "Nur ungelesene",
  typeLabel: "Art",
  allTypes: "Alle Arten",
  types: { assigned: "Zuweisungen", mention: "Erwähnungen", reply: "Antworten", status: "Statuswechsel", due_tomorrow: "Fällig morgen" },
  noMatch: "Keine Benachrichtigungen für diesen Filter.",
  markUnread: "Als ungelesen markieren",
  markRead: "Als gelesen markieren",
  remindLater: "Später erinnern",
  remind: { hour: "In 1 Stunde", tomorrow: "Morgen, 9 Uhr", nextWeek: "Nächsten Montag, 9 Uhr" },
  actionsFor: (text: string) => `Aktionen: ${text}`,
  snoozed: "Wir erinnern dich daran.",
} as const;
