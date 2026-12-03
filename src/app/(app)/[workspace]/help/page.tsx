import type { Metadata } from "next";
import Link from "next/link";
import { ConnectGuide, connectorName, connectUrls } from "@/components/ai/connect-guide";
import { requireMember } from "@/lib/authz";
import { env } from "@/lib/env";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).ai.helpTitle };
}

type Props = { params: Promise<{ workspace: string }> };

/** Help: how to connect AI assistants (owner's wish 2026-12-03), plus a pointer to the shortcuts. */
export default async function HelpPage({ params }: Props) {
  const t = await getT();
  const { workspace: slug } = await params;
  await requireMember({ slug });
  const settings = `/${slug}/settings/claude`;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 p-4 md:p-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">{t.ai.helpTitle}</h1>
        <p className="text-muted">{t.ai.helpIntro}</p>
      </header>
      <ConnectGuide
        urls={connectUrls(env.APP_URL)}
        name={connectorName(env.APP_URL, env.SELF_HOSTED)}
        gemini={
          <Link href={`${settings}#ai-gemini`} className="text-[13px] text-accent-strong underline">
            {t.ai.settingsLink}
          </Link>
        }
      />
      <p className="text-[13px] text-muted">
        <Link href={settings} className="text-accent-strong underline">
          {t.ai.settingsLink}
        </Link>
      </p>
      <p className="text-[13px] text-muted">{t.ai.helpShortcuts}</p>
    </div>
  );
}
