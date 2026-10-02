import Link from "next/link";
import { ButtonLink, Empty, PageTitle } from "@/components/ui";
import { AppCard } from "@/components/AppCard";
import { CaptureDock } from "@/components/CaptureDock";
import { listApps, listCollections } from "@/lib/apps";
import { previewRows } from "@/lib/records";
import { requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

export default async function AppsPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const { new: fresh } = await searchParams;
  await requirePageAccess();
  const tenantId = await currentTenantId();
  const [apps, collections] = await Promise.all([listApps(tenantId), listCollections(tenantId)]);
  // Only each app's first table is previewed: its newest few rows, fetched in one query.
  const firstTables = apps.map((a) => collections.find((c) => c.appId === a.id)).filter((c) => c != null);
  const records = await previewRows(tenantId, firstTables.map((c) => c.id));
  return (
    <div className="space-y-10">
      <div className="flex items-center justify-between gap-4">
        <PageTitle>Your apps</PageTitle>
        <ButtonLink href="/" variant="secondary">
          + New app
        </ButtonLink>
      </div>
      {apps.length === 0 ? (
        <Empty>
          <Link href="/" className="text-ink underline">
            Build your first app
          </Link>
        </Empty>
      ) : (
        // Three across on a phone too: the cards scale down as a whole (see AppCard).
        <div className="grid grid-cols-3 gap-x-3 gap-y-6 sm:grid-cols-2 sm:gap-x-8 sm:gap-y-10 lg:grid-cols-3">
          {apps.map((a) => (
            <AppCard key={a.id} app={a} collections={collections.filter((c) => c.appId === a.id)} records={records} fresh={a.slug === fresh} />
          ))}
        </div>
      )}
      {/* No appId: the decision model picks the app too, and the entry flies into its card. */}
      {apps.length > 0 && <CaptureDock />}
    </div>
  );
}
