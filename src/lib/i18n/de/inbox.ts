export default {
  title: "Inbox",
  unread: (n: number) => (n === 1 ? "1 ungelesen" : `${n} ungelesen`),
  empty: "Keine Benachrichtigungen. Hier landen Zuweisungen, Erwähnungen und Statuswechsel an deinen Aufgaben.",
  markAll: "Alle als gelesen markieren",
  settingsHint: "E-Mails, Desktop-Benachrichtigungen und Ruhezeit:",
  settingsLink: "Benachrichtigungen einstellen",
  navLabel: (n: number) => (n ? `Inbox, ${n} ungelesen` : "Inbox"),
} as const;
