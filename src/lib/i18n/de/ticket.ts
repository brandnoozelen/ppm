export default {
  statusOf: (ticket: string, status: string) => `Status von ${ticket}: ${status}`,
  priorityOf: (ticket: string, p: string) => `Priorität von ${ticket}: ${p}`,
  assigneeOf: (ticket: string, name: string) => `Zuständig für ${ticket}: ${name}`,
  dueOf: (ticket: string) => `Fälligkeit von ${ticket}`,
  startOf: (ticket: string) => `Start von ${ticket}`,
  start: "Start",
  extraAssignees: "Weitere Personen",
  addPerson: "Person hinzufügen",
  addPersonTo: (ticket: string) => `Weitere Person zu ${ticket} hinzufügen`,
  removePerson: (name: string) => `${name} entfernen`,
  morePeople: (n: number) => `${n} weitere`,
} as const;
