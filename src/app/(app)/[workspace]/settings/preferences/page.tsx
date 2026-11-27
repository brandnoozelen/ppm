import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getPrefs } from "@/db/queries/explorer";
import { getNotificationPrefs } from "@/db/queries/notifications";
import { hasRole, requireMember } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { DEFAULT_COLORS, isThemeColors, THEME_COOKIE, type ThemeMode } from "@/lib/theme";
import { AppearanceForm } from "./appearance-form";
import { NotificationsForm } from "./notifications-form";
import { TicketViewForm } from "./ticket-view-form";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).preferences.title };
}

type Props = { params: Promise<{ workspace: string }> };

/** Personal settings: appearance (colors, light/dark), how tickets open, notifications. */
export default async function PreferencesPage({ params }: Props) {
  const t = await getT();
  const { workspace: slug } = await params;
  const ctx = await requireMember({ slug });
  const [prefs, notify] = await Promise.all([getPrefs(ctx.workspace.id, ctx.user.id), getNotificationPrefs(ctx.workspace.id, ctx.user.id)]);
  const cookie = (await cookies()).get(THEME_COOKIE)?.value;
  const mode: ThemeMode = cookie === "light" || cookie === "dark" ? cookie : "system";
  const workspaceDefault = isThemeColors(ctx.workspace.themeColors) ? ctx.workspace.themeColors : DEFAULT_COLORS;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 p-4 md:p-6">
      <h1 className="text-xl font-semibold">{t.preferences.title}</h1>
      <section aria-labelledby="appearance-heading" className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-surface p-4 md:p-6">
        <div>
          <h2 id="appearance-heading" className="text-lg font-semibold">{t.preferences.appearance}</h2>
          <p className="text-muted">{t.preferences.appearanceIntro}</p>
        </div>
        <AppearanceForm
          workspaceId={ctx.workspace.id}
          mode={mode}
          colors={prefs.themeColors ?? workspaceDefault}
          workspaceDefault={workspaceDefault}
          canSetDefault={hasRole(ctx, "admin")}
          userName={ctx.user.name}
        />
      </section>
      <section aria-labelledby="ticket-view-heading" className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-4 md:p-6">
        <h2 id="ticket-view-heading" className="text-lg font-semibold">{t.preferences.ticketView}</h2>
        <TicketViewForm />
      </section>
      <section id="notifications" aria-labelledby="notifications-heading" className="flex scroll-mt-4 flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-4 md:p-6">
        <h2 id="notifications-heading" className="text-lg font-semibold">{t.preferences.notifications}</h2>
        <NotificationsForm workspaceId={ctx.workspace.id} prefs={{ email: notify.email, desktop: notify.desktop, quietStart: notify.quietStart, quietEnd: notify.quietEnd, muted: notify.muted }} />
      </section>
    </div>
  );
}
