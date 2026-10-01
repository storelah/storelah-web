import Link from "next/link";
import { ButtonLink, Empty, PageTitle } from "@/components/ui";
import { AppCard } from "@/components/AppCard";
import { listApps, listCollections, listRecords } from "@/lib/apps";
import { requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

export default async function AppsPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const { new: fresh } = await searchParams;
  await requirePageAccess();
  const tenantId = await currentTenantId();
  const [apps, collections] = await Promise.all([listApps(tenantId), listCollections(tenantId)]);
  // Only each app's first table is previewed.
  const firstTables = apps.map((a) => collections.find((c) => c.appId === a.id)).filter((c) => c != null);
  const records = await listRecords(tenantId, firstTables.map((c) => c.id));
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
        <div className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {apps.map((a) => (
            <AppCard key={a.id} app={a} collections={collections.filter((c) => c.appId === a.id)} records={records} fresh={a.slug === fresh} />
          ))}
        </div>
      )}
    </div>
  );
}
