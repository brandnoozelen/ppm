// Loaded on every page (sidebar badge): only what the shell needs; the inbox's own strings are in ./inboxTools.ts.
export default {
  title: "Inbox",
  navLabel: (n: number) => (n ? `Inbox, ${n} ungelesen` : "Inbox"),
} as const;
