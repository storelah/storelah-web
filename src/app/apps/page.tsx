import Link from "next/link";
import { ButtonLink, Empty, PageTitle } from "@/components/ui";
import { AppsGrid } from "@/components/AppsGrid";
import { DockSlot } from "@/components/DockSlot";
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
        <ButtonLink href="/" variant="secondary" aria-label="New app" className="max-sm:h-11 max-sm:w-11 max-sm:px-0">
          <span aria-hidden className="text-lg leading-none sm:hidden">+</span>
          <span className="max-sm:hidden">+ New app</span>
        </ButtonLink>
      </div>
      {apps.length === 0 ? (
        <Empty>
          <Link href="/" className="text-ink underline">
            Build your first app
          </Link>
        </Empty>
      ) : (
        // A home screen of app icons on a phone, window cards from sm up. Hold an app to edit or delete apps (AppsGrid).
        <AppsGrid apps={apps} collections={collections} records={records} fresh={fresh} />
      )}
      {/* The record button on a computer screen (phones always have it in the tab bar). No appId: the decision model
          picks the app too, and the entry flies into its card. */}
      {apps.length > 0 && <DockSlot />}
    </div>
  );
}
