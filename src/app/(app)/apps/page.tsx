import Link from "next/link";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { ButtonLink, PageTitle } from "@/components/ui";
import { AppsGrid } from "@/components/AppsGrid";
import { BuildAppButton } from "@/components/BuildAppButton";
import { DockSlot } from "@/components/DockSlot";
import { readGallery, splitStarters } from "@/components/templates/gallery";
import { StarterGrid } from "@/components/templates/StarterCard";
import { listApps, listCollections } from "@/lib/apps";
import { pageMember } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

export default async function AppsPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const { new: fresh } = await searchParams;
  // A visitor has no workspace: the page shows as it would for a new member, with the starters to begin from.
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
        <NoAppsYet />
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

/**
 * No apps yet (a visitor, or a new account): Storelah's starters to begin from, the same ones the Build page lists,
 * each opening its template page, and a way on to the whole gallery.
 */
async function NoAppsYet() {
  const { starters } = splitStarters((await readGallery({ mine: false })).published);
  return (
    <section aria-labelledby="no-apps-heading" className="space-y-5">
      <div className="space-y-1">
        <h2 id="no-apps-heading" className="text-xl font-normal tracking-tight text-ink sm:text-2xl">
          Start with a starter
        </h2>
        <p className="max-w-xl text-sm leading-relaxed text-ink-2">
          No apps yet. Pick a base to make your own, or{" "}
          <Link href="/build" className="text-ink underline underline-offset-2">
            describe one from scratch
          </Link>
          .
        </p>
      </div>
      {starters.length > 0 && <StarterGrid starters={starters} />}
      <Link
        href="/templates"
        className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] text-sm text-ink-3 transition-colors outline-none hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2"
      >
        Browse all templates
        <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.8} />
      </Link>
    </section>
  );
}
