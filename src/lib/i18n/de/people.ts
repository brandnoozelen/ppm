// "Verantwortlich" and person groups on a task (ADR 024) – loaded with the list cells and the detail, not up front.
export default {
  responsible: "Verantwortlich",
  creatorAlways: (name: string) => `${name} hat die Aufgabe erstellt und bleibt immer verantwortlich`,
  creator: "Ersteller",
  addResponsibleTo: (ticket: string) => `Verantwortliche Person zu ${ticket} hinzufügen`,
  groups: "Gruppen",
  addGroup: "Gruppe zuweisen",
  addGroupTo: (ticket: string) => `Gruppe zu ${ticket} zuweisen`,
  removeGroup: (name: string) => `Gruppe ${name} entfernen`,
  groupMembers: (name: string, n: number) => `Gruppe ${name}, ${n === 1 ? "1 Mitglied" : `${n} Mitglieder`}`,
} as const;
