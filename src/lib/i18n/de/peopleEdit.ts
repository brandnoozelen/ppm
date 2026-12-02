// Editors for "Verantwortlich" and person groups in the task detail (ADR 024) – loaded with the detail only.
export default {
  creator: "Ersteller",
  addResponsibleTo: (ticket: string) => `Verantwortliche Person zu ${ticket} hinzufügen`,
  addGroup: "Gruppe zuweisen",
  addGroupTo: (ticket: string) => `Gruppe zu ${ticket} zuweisen`,
  removeGroup: (name: string) => `Gruppe ${name} entfernen`,
} as const;
