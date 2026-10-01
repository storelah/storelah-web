import Link from "next/link";
import { notFound } from "next/navigation";
import { AppView } from "@/components/AppView";
import { PageTitle } from "@/components/ui";
import { getAppBundle, listCaptures, listRecords } from "@/lib/apps";
import { requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

/** Frame 3: the app's data, with the floating record button. */
export default async function AppPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await requirePageAccess();
  const tenantId = await currentTenantId();
  const bundle = await getAppBundle(tenantId, slug);
  if (!bundle) notFound();
  const ids = bundle.collections.map((c) => c.id);
  const [records, captures] = await Promise.all([listRecords(tenantId, ids), listCaptures(tenantId, 30)]);
  const appCaptures = captures.filter((c) => c.collectionId == null || ids.includes(c.collectionId));

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link href="/apps" className="text-xs text-ink-3 hover:text-ink">
          ← Apps
        </Link>
        <PageTitle sub={bundle.app.description}>{bundle.app.name}</PageTitle>
      </div>
      <AppView bundle={bundle} records={records} captures={appCaptures} />
    </div>
  );
}
