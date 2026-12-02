// "Verantwortlich" and person groups in list cells and the detail (ADR 024). Editor strings: peopleEdit.
export default {
  responsible: "Verantwortlich",
  creatorAlways: (name: string) => `${name} hat die Aufgabe erstellt und bleibt immer verantwortlich`,
  groups: "Gruppen",
  groupMembers: (name: string, n: number) => `Gruppe ${name}, ${n === 1 ? "1 Mitglied" : `${n} Mitglieder`}`,
} as const;
