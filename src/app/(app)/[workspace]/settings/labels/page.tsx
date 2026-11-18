import { redirect } from "next/navigation";

type Props = { params: Promise<{ workspace: string }> };

/** Old address (labels became tags, 2026-11-18). */
export default async function LabelsRedirect({ params }: Props) {
  const { workspace } = await params;
  redirect(`/${workspace}/settings/tags`);
}
