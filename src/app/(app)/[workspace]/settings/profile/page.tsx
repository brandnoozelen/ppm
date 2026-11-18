import type { Metadata } from "next";
import { requireMember } from "@/lib/authz";
import { getT } from "@/lib/i18n/server";
import { AvatarForm, NameForm } from "./profile-forms";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).profile.title };
}

type Props = { params: Promise<{ workspace: string }> };

/** The person's own name and picture (shown in every workspace). */
export default async function ProfilePage({ params }: Props) {
  const t = await getT();
  const { workspace: slug } = await params;
  const { user, workspace } = await requireMember({ slug });
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 md:p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">{t.profile.title}</h1>
        <p className="text-muted">{t.profile.intro}</p>
      </header>
      <section aria-labelledby="picture-heading" className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-4">
        <h2 id="picture-heading" className="font-semibold">{t.profile.pictureTitle}</h2>
        <AvatarForm workspaceId={workspace.id} user={{ id: user.id, name: user.name, image: user.image ?? null }} />
      </section>
      <section aria-labelledby="name-heading" className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-4">
        <h2 id="name-heading" className="font-semibold">{t.profile.nameTitle}</h2>
        <NameForm workspaceId={workspace.id} name={user.name} />
        <p className="text-xs text-muted">{t.profile.email(user.email)}</p>
      </section>
    </div>
  );
}
