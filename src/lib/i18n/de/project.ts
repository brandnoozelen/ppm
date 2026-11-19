export default {
  empty: "Noch keine Aufgaben in diesem Space.",
  tableCaption: (name: string) => `Aufgaben in ${name}`,
  colKey: "ID",
  colTitle: "Titel",
  colStatus: "Status",
  colPriority: "Priorität",
} as const;
