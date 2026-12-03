import type { ReactNode } from "react";
import { getT } from "@/lib/i18n/server";

// How to connect Claude, ChatGPT and Gemini to the MCP server – shared by settings "API & KI" and
// the help page. Org-wide rollout first (owner's wish 2026-12-03): one admin adds the connector,
// everyone signs in with their own account, so permissions and history stay per person.

export type ConnectUrls = { mcp: string; authorize: string; token: string };

export function connectUrls(appUrl: string): ConnectUrls {
  return {
    mcp: new URL("/mcp", appUrl).toString(),
    authorize: new URL("/api/auth/oauth2/authorize", appUrl).toString(),
    token: new URL("/api/auth/oauth2/token", appUrl).toString(),
  };
}

/** Name suggested for the connector: "PPM" for ppm.firma.de on a company instance, else the product. */
export function connectorName(appUrl: string, selfHosted: boolean): string {
  const first = new URL(appUrl).hostname.split(".")[0] ?? "";
  return selfHosted && first && first !== "www" && first !== "localhost" ? first.toUpperCase() : "inhouseticket";
}

export const GEMINI_SCOPES = "openid profile email offline_access";

export function Code({ label, children }: { label: string; children: string }) {
  return (
    <pre tabIndex={0} aria-label={label} className="overflow-x-auto rounded-[var(--radius-badge)] border border-border bg-bg p-3 font-mono text-[12px] leading-relaxed">
      <code>{children}</code>
    </pre>
  );
}

function Steps({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid gap-x-3 gap-y-2 text-[13px] sm:grid-cols-[max-content_1fr]">
      {rows.map(([label, text]) => (
        <div key={label} className="contents">
          <dt className="font-medium">{label}</dt>
          <dd className="text-secondary">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

function Platform({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-4">
      <h3 id={id} className="font-semibold">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** `gemini` fills the Gemini card: client list and button in the settings, a link on the help page. */
export async function ConnectGuide({ urls, name, gemini, headingLevel = 2 }: { urls: ConnectUrls; name: string; gemini: ReactNode; headingLevel?: 1 | 2 }) {
  const t = await getT();
  const a = t.ai;
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return (
    <section aria-labelledby="ai-connect-heading" className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <Heading id="ai-connect-heading" className={headingLevel === 1 ? "text-xl font-semibold" : "font-semibold"}>
          {a.title}
        </Heading>
        <p className="text-muted">{a.intro}</p>
      </header>

      <div className="flex flex-col gap-1">
        <p className="text-[13px] font-medium">{a.urlLabel}</p>
        <Code label={a.urlLabel}>{urls.mcp}</Code>
      </div>

      <div className="rounded-[var(--radius-card)] border border-accent bg-surface p-4">
        <p className="mb-2 font-semibold">{a.recommendedTitle}</p>
        <ul className="list-disc space-y-1 pl-5 text-[13px] text-secondary">
          {a.recommended.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </div>

      <Platform id="ai-claude" title={a.claude.title}>
        <Steps rows={[[a.adminLabel, a.claude.admin(name)], [a.everyoneLabel, a.claude.everyone(name)], [a.aloneLabel, a.claude.alone]]} />
      </Platform>

      <Platform id="ai-chatgpt" title={a.chatgpt.title}>
        <Steps rows={[[a.adminLabel, a.chatgpt.admin(name)], [a.everyoneLabel, a.chatgpt.everyone(name)], [a.aloneLabel, a.chatgpt.alone]]} />
      </Platform>

      <Platform id="ai-gemini" title={a.gemini.title}>
        <Steps
          rows={[
            [
              a.adminLabel,
              <span key="g" className="flex flex-col gap-2">
                <span>{a.gemini.admin}</span>
                <span className="grid gap-1">
                  {(
                    [
                      [a.gemini.fields.server, urls.mcp],
                      [a.gemini.fields.authorize, urls.authorize],
                      [a.gemini.fields.token, urls.token],
                      [a.gemini.fields.scopes, GEMINI_SCOPES],
                    ] as const
                  ).map(([label, value]) => (
                    <span key={label} className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-muted">{label}:</span>
                      <code className="font-mono text-[12px] break-all text-text">{value}</code>
                    </span>
                  ))}
                </span>
              </span>,
            ],
            [a.everyoneLabel, a.gemini.everyone],
          ]}
        />
        {gemini}
        <p className="text-[13px] text-muted">{a.gemini.cli}</p>
      </Platform>

      <p className="text-[13px] text-muted">{a.workspaceNote}</p>
      <p className="text-[13px] text-muted">{a.menuNote}</p>
    </section>
  );
}
