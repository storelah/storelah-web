import Link from "next/link";
import { ButtonLink, NothingYet, PageTitle } from "@/components/ui";
import { AppsGrid } from "@/components/AppsGrid";
import { BuildAppButton } from "@/components/BuildAppButton";
import { DockSlot } from "@/components/DockSlot";
import { listApps, listCollections } from "@/lib/apps";
import { pageMember } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

export default async function AppsPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const { new: fresh } = await searchParams;
  // A visitor has no workspace: the page shows as it would for a new member, empty.
  const member = await pageMember();
  const tenantId = member ? await currentTenantId() : null;
  const [apps, collections] = tenantId ? await Promise.all([listApps(tenantId), listCollections(tenantId)]) : [[], []];
  return (
    <div className="space-y-10">
      <div className="flex items-center justify-between gap-4">
        <PageTitle>Your apps</PageTitle>
        <BuildAppButton className="sm:hidden" />
        <ButtonLink href="/build" variant="secondary" className="max-sm:hidden">
          + New app
        </ButtonLink>
      </div>
      {apps.length === 0 ? (
        <NothingYet>
          Your apps will show up here.{" "}
          <Link href="/build" className="text-ink underline underline-offset-2">
            Build your first app
          </Link>
        </NothingYet>
      ) : (
        // A home screen of app icons on a phone, window cards from sm up. Hold an app to edit or delete apps (AppsGrid).
        <AppsGrid apps={apps} collections={collections} fresh={fresh} />
      )}
      {/* The record button on a computer screen (phones always have it in the tab bar). No appId: the decision model
          picks the app too, and the entry flies into its card. */}
      {apps.length > 0 && <DockSlot />}
    </div>
  );
}
