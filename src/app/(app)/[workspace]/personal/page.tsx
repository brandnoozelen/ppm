import { redirect } from "next/navigation";
import { ensurePersonalList } from "@/db/queries/personal";
import { requireMember } from "@/lib/authz";
import { getLocale, getT } from "@/lib/i18n/server";

type Props = { params: Promise<{ workspace: string }> };

/** "Persönliche Liste" (ADR 023): made on first visit, then the person's private space. */
export default async function PersonalListPage({ params }: Props) {
  const { workspace: slug } = await params;
  const ctx = await requireMember({ slug });
  const key = await ensurePersonalList(ctx.workspace.id, ctx.user.id, (await getT()).me.personal, await getLocale());
  redirect(`/${ctx.workspace.slug}/p/${key}`);
}
