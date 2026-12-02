export default {
  title: "Meine Aufgaben",
  personal: "Persönliche Liste",
  personalHint: "Nur für dich sichtbar",
  titleOf: (name: string) => `Aufgaben von ${name}`,
  empty: "Nichts offen, das dir zugewiesen ist. 🎉",
  emptyOther: "Keine offenen Aufgaben zugewiesen.",
  selectTask: (key: string, title: string) => `${key} ${title} auswählen`,
  selectAllIn: (section: string, n: number) => `Alle ${n} in „${section}“ auswählen`,
  count: (n: number) => (n === 1 ? "1 offene Aufgabe in allen Spaces" : `${n} offene Aufgaben in allen Spaces`),
} as const;
