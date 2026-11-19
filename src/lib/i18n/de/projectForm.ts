export default {
  name: "Name",
  key: "Kürzel",
  keyHint: (key: string) => `Aufgaben heißen dann ${key}-1, ${key}-2 … Das Kürzel lässt sich später nicht ändern.`,
  color: "Farbe",
  icon: "Icon",
  iconPlaceholder: "z. B. 📣",
  iconHint: "Optional, genau ein Emoji.",
  folder: "Gruppe",
  noFolder: "Keine Gruppe",
} as const;
