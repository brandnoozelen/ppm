// Timings (ADR 022): a task hangs on a key date ("Stichtag", another task) with a rule in words,
// e.g. "2 Tage vor Magazin Druck", "1 Woche nach HV", "Fr nach HV". Pure and client-safe (no Zod,
// no DB): the detail view, the template dialog and the server compute dates the same way.
//
// Decided by the team (20.11.2026): calendar days; a computed date never falls on a weekend (it moves
// to the Friday before); an explicitly named weekday ("So nach HV") is kept as written.

export const MAX_TIMING_RULE = 100;

export type TimingRule =
  /** Shift by days and/or calendar months; 0/0 = on the key date itself. */
  | { kind: "offset"; days: number; months: number }
  /** The nth given weekday (0 = Sunday … 6 = Saturday) after (dir 1) or before (dir -1) the key date. */
  | { kind: "weekday"; weekday: number; nth: number; dir: 1 | -1 };

/** Short names the team uses for key dates. */
const ALIASES: Record<string, string> = { hv: "hauptversand" };

const WEEKDAYS: Array<[RegExp, number]> = [
  [/^mo(ntag)?\.?$/, 1],
  [/^di(enstag)?\.?$/, 2],
  [/^mi(ttwoch)?\.?$/, 3],
  [/^do(nnerstag)?\.?$/, 4],
  [/^fr(eitag)?\.?$/, 5],
  [/^sa(mstag)?\.?$/, 6],
  [/^so(nntag)?\.?$/, 0],
];

/** Lower case, single spaces, no notes in brackets, no leading "ab"/"bis"/"spätestens"/"ca.". */
export function normalizeRule(text: string): string {
  return text
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(ab|bis|spätestens|spaetestens|ca\.?|circa)\s+/, "")
    .trim();
}

const nameKey = (name: string) => {
  const n = normalizeRule(name);
  return ALIASES[n] ?? n;
};

/** True when `text` names the key date `anchorName` (also by its short name, e.g. "HV"). */
export function namesAnchor(text: string, anchorName: string): boolean {
  const want = nameKey(anchorName);
  if (!want) return false;
  const words = normalizeRule(text);
  if (nameKey(words) === want || words.endsWith(` ${want}`) || words === want) return true;
  return Object.entries(ALIASES).some(([short, long]) => long === want && new RegExp(`(^|\\s)${short}$`).test(words));
}

/**
 * Reads a rule. `anchorName`: the key date's name, so that a rule that only repeats it ("Packstart")
 * means "on the key date". An empty rule also means "on the key date". Null = not computable
 * ("2. Woche des Folgemonats") – the date stays manual.
 */
export function parseTiming(text: string | null | undefined, anchorName?: string | null): TimingRule | null {
  const rule = normalizeRule(text ?? "");
  if (!rule) return { kind: "offset", days: 0, months: 0 };
  const offset = /^(\d{1,3})\s*(tag|tage|tagen|tager|woche|wochen|monat|monate|monaten)\s+(vor|nach)\b/.exec(rule);
  if (offset) {
    const n = Number(offset[1]) * (offset[3] === "vor" ? -1 : 1);
    const unit = offset[2]!;
    if (unit.startsWith("monat")) return { kind: "offset", days: 0, months: n };
    return { kind: "offset", days: unit.startsWith("woche") ? n * 7 : n, months: 0 };
  }
  const weekday = /^(?:(\d)\.\s*)?([a-zäöü]+\.?)\s+(nach|vor)\b/.exec(rule);
  if (weekday) {
    const day = WEEKDAYS.find(([re]) => re.test(weekday[2]!))?.[1];
    if (day !== undefined) return { kind: "weekday", weekday: day, nth: Number(weekday[1] ?? 1) || 1, dir: weekday[3] === "vor" ? -1 : 1 };
  }
  if (anchorName && nameKey(rule) === nameKey(anchorName)) return { kind: "offset", days: 0, months: 0 };
  return null;
}

const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
const toDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

function addMonths(d: Date, n: number): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last)));
}

/** Saturday and Sunday move to the Friday before. */
export function avoidWeekend(day: string): string {
  const d = toDate(day);
  const w = d.getUTCDay();
  return w === 6 ? toDay(addDays(d, -1)) : w === 0 ? toDay(addDays(d, -2)) : day;
}

/** The date a rule gives for a key date ("YYYY-MM-DD"). */
export function timingDate(anchorDay: string, rule: TimingRule): string {
  const base = toDate(anchorDay);
  if (rule.kind === "offset") return avoidWeekend(toDay(addDays(addMonths(base, rule.months), rule.days)));
  let d = base;
  for (let found = 0; found < rule.nth; ) {
    d = addDays(d, rule.dir);
    if (d.getUTCDay() === rule.weekday) found++;
  }
  return toDay(d);
}

/** Date for a task with this key date and rule, or null (no key date, or the rule is not computable). */
export function dueFromTiming(anchorDay: string | null, rule: string | null, anchorName?: string | null): string | null {
  if (!anchorDay) return null;
  const parsed = parseTiming(rule, anchorName);
  return parsed ? timingDate(anchorDay, parsed) : null;
}
