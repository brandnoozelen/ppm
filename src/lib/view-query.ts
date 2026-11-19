// Shared by client and server: which URL parameters make up a saved view.
export const VIEW_PARAMS = ["assignee", "priority", "due", "label", "type", "q", "group", "sort", "view", "done", "subtasks", "cf", "fields", "list"] as const;
/** Custom field filters and columns list ids, so they get more room than the other values. */
const LONG = new Set<string>(["cf", "fields"]);

export function cleanViewQuery(query: string | URLSearchParams): string {
  const input = typeof query === "string" ? new URLSearchParams(query) : query;
  const out = new URLSearchParams();
  for (const key of VIEW_PARAMS) {
    const v = input.get(key);
    if (v) out.set(key, v.slice(0, LONG.has(key) ? 1500 : 200));
  }
  return out.toString();
}
