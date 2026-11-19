// Next.js calls register() once per server start. In production a light in-process scheduler
// runs the daily digest (single container; the digest itself is idempotent per day), deletes
// expired registrations (retention promised in the privacy policy, ADR 005) and polls the
// integrations every 5 minutes – every 30 while their webhook is healthy (ADR 008; a lease per
// integration keeps runs single even if more containers ever run) and removes attachment files
// whose rows are gone (ADR 012); change log entries older than 2 years go (ADR 019).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { runDailyDigest } = await import("@/lib/digest");
  const { deleteExpiredRegistrations } = await import("@/db/queries/registrations");
  const { startIntegrationPolling } = await import("@/lib/integrations/poller");
  const { sweepAttachmentFiles } = await import("@/db/queries/ticket-parts");
  const { sweepAvatarFiles } = await import("@/db/queries/profile");
  const { deleteOldChanges } = await import("@/db/queries/change-log");
  let lastSweep = 0;
  const tick = () => {
    runDailyDigest().catch((e: unknown) => console.error("digest: run failed", e instanceof Error ? e.message : e));
    deleteExpiredRegistrations().catch((e: unknown) => console.error("registrations: cleanup failed", e instanceof Error ? e.message : e));
    // Files of deleted tickets/projects/workspaces (the rows go by cascade), every 6 hours (ADR 012).
    if (Date.now() - lastSweep > 6 * 60 * 60_000) {
      lastSweep = Date.now();
      sweepAttachmentFiles()
        .then((n) => n > 0 && console.info(`attachments: removed ${n} orphaned files`))
        .catch((e: unknown) => console.error("attachments: sweep failed", e instanceof Error ? e.message : e));
      sweepAvatarFiles().catch((e: unknown) => console.error("avatars: sweep failed", e instanceof Error ? e.message : e));
      // Change log retention: 2 years (ADR 019).
      deleteOldChanges().catch((e: unknown) => console.error("change log: cleanup failed", e instanceof Error ? e.message : e));
    }
  };
  setTimeout(tick, 60_000);
  setInterval(tick, 15 * 60_000);
  // "Instant" e-mails (ADR 015): every 2 minutes, a few minutes after the event.
  const { runInstantMails } = await import("@/lib/digest");
  setInterval(() => {
    runInstantMails().catch((e: unknown) => console.error("instant mail: run failed", e instanceof Error ? e.message : e));
  }, 2 * 60_000);
  startIntegrationPolling();
}
