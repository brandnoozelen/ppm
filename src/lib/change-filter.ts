// Filters of the change log (ADR 019) from the query string – page and CSV export read the same.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (s: string) => DAY.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

export type ChangeQuery = { projectId?: string; actorId?: string; from?: string; to?: string; before?: { at: string; id: string } };

export function readChangeQuery(params: URLSearchParams | Record<string, string | string[] | undefined>): ChangeQuery {
  const get = (k: string) => {
    const v = params instanceof URLSearchParams ? params.get(k) : params[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  };
  const q: ChangeQuery = {};
  const space = get("space");
  if (space && UUID.test(space)) q.projectId = space;
  const person = get("person");
  if (person && person.length <= 100) q.actorId = person;
  const from = get("from");
  if (from && validDay(from)) q.from = from;
  const to = get("to");
  if (to && validDay(to)) q.to = to;
  const before = get("before");
  const [at, id] = (before ?? "").split("~");
  if (at && id && UUID.test(id) && !Number.isNaN(Date.parse(at))) q.before = { at: new Date(at).toISOString(), id };
  return q;
}

/** Query string of a filter (without the page position). */
export function changeQueryString(q: ChangeQuery, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams();
  if (q.projectId) p.set("space", q.projectId);
  if (q.actorId) p.set("person", q.actorId);
  if (q.from) p.set("from", q.from);
  if (q.to) p.set("to", q.to);
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
}
