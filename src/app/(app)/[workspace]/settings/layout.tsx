import { hasRole, requireMember } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { SettingsNav, type SettingsLink } from "./settings-nav";

type Props = { children: React.ReactNode; params: Promise<{ workspace: string }> };

/**
 * One home for all settings (owner's wish 2026-11-18): personal pages and – for admins – the workspace
 * pages, as tabs above each settings page. The pages check permissions themselves.
 */
export default async function SettingsLayout({ children, params }: Props) {
  const t = await getT();
  const { workspace: slug } = await params;
  const ctx = await requireMember({ slug });
  const admin = hasRole(ctx, "admin");
  const base = `/${slug}/settings`;
  const personal: SettingsLink[] = [
    { href: `${base}/profile`, label: t.shell.pages.profile },
    { href: `${base}/preferences`, label: t.settingsNav.preferences },
    { href: `${base}/account`, label: t.shell.pages.account },
    { href: `${base}/claude`, label: t.shell.pages.claudeNav },
  ];
  const workspace: SettingsLink[] = [
    ...(admin ? [{ href: `${base}/members`, label: t.shell.pages.members }] : []),
    { href: `${base}/tags`, label: t.shell.pages.labels },
    { href: `${base}/fields`, label: t.fields.nav },
    ...(admin
      ? [
          { href: `${base}/data`, label: t.shell.pages.dataNav },
          { href: `${base}/integrations`, label: t.shell.pages.integrations },
          { href: `${base}/changes`, label: t.changes.nav },
        ]
      : []),
  ];
  return (
    <div className="flex flex-col">
      <SettingsNav label={t.settingsNav.label} groups={[{ title: t.settingsNav.personal, links: personal }, { title: t.settingsNav.workspace, links: workspace }]} />
      {children}
    </div>
  );
}
