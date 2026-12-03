export default {
  aTicket: "eine Aufgabe",
  assigned: (who: string, what: string) => `${who} hat dir ${what} zugewiesen`,
  mention: (who: string, what: string) => `${who} hat dich in ${what} erwähnt`,
  reply: (who: string, what: string) => `${who} hat auf deinen Kommentar in ${what} geantwortet`,
  status: (who: string, what: string, to: string) => `${who} hat ${what} auf „${to}“ gesetzt`,
  dueTomorrow: (what: string) => `${what} ist morgen fällig`,
  dueToday: (what: string) => `${what} ist heute fällig`,
  duePast: (what: string, due: string) => `${what} war am ${due.slice(8, 10)}.${due.slice(5, 7)}. fällig`,
  unreadSr: "ungelesen",
} as const;
