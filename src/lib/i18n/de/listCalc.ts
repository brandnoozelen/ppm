// "Berechnen" under the list columns (feedback 2026-12-01) – apart from ./list.ts, which the space page
// loads up front, so these strings come with the lazily loaded row only.
export default {
  calc: "Berechnen",
  calcFor: (field: string) => `${field} berechnen`,
  calcOff: (field: string) => `Berechnung für ${field} ausblenden`,
  filled: (n: number, total: number) => `${n} von ${total}`,
  filledOf: (field: string, n: number, total: number) => `${field}: ${n} von ${total} ausgefüllt`,
} as const;
