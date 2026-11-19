import "server-only";
import { env } from "@/lib/env";
import { getEmailDomain, isCompanyEmail } from "@/lib/freemail";
import { isExemptEmail } from "@/lib/superadmin";

// Who may use this instance at all, by e-mail domain (ALLOWED_EMAIL_DOMAINS). Without the setting
// the usual rules apply: company addresses only (freemail block), operators and testers exempt.

/** True when the address's domain is on the list – or no list is set. Exact domains, no subdomains. */
export function domainAllowed(email: string, allowed: readonly string[] = env.ALLOWED_EMAIL_DOMAINS): boolean {
  if (allowed.length === 0) return true;
  const domain = getEmailDomain(email.trim().toLowerCase());
  return Boolean(domain) && allowed.includes(domain!);
}

/** Whether the address may sign up or sign in: the domain list when set, otherwise the freemail rule. */
export function emailAllowed(email: string): boolean {
  if (env.ALLOWED_EMAIL_DOMAINS.length > 0) return domainAllowed(email);
  return isCompanyEmail(email) || isExemptEmail(email);
}

/** The refusal shown for an address that is not allowed (names the allowed domains, if any). */
export function refusal(t: { auth: { freemail: string; domainNotAllowed: (domains: string) => string } }): string {
  const list = env.ALLOWED_EMAIL_DOMAINS;
  return list.length ? t.auth.domainNotAllowed(list.map((d) => `@${d}`).join(", ")) : t.auth.freemail;
}
