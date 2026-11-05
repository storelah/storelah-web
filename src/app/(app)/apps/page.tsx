import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { ButtonLink, PageTitle } from "@/components/ui";
import { AppsGrid } from "@/components/AppsGrid";
import { BuildAppButton } from "@/components/BuildAppButton";
import { DockSlot } from "@/components/DockSlot";
import { featured, readGallery } from "@/components/templates/gallery";
import { templateHref } from "@/components/templates/links";
import { StarterGrid } from "@/components/templates/StarterCard";
import { listApps, listCollections } from "@/lib/apps";
import { requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { getTemplate } from "@/lib/templates/templates";
import { needsSetup } from "@storelah/shared/templates/spec";

export const dynamic = "force-dynamic";

export default async function AppsPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
  const { new: fresh } = await searchParams;
  // The page gates itself: the layout's gate does not run again on a client-side navigation.
  await requirePageAccess();
  const tenantId = await currentTenantId();
  const [apps, collections] = await Promise.all([listApps(tenantId), listCollections(tenantId)]);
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
        <NoAppsYet tenantId={tenantId} />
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
 * No apps yet (a new account): Storelah's three featured templates to begin from, the same ones the Build page lists,
 * and a way on to the whole gallery. Each opens the Build page with it picked, but one only setup can start (Expenses)
 * opens its template page, which says to set it up in the Storelah app.
 */
async function NoAppsYet({ tenantId }: { tenantId: string }) {
  const starters = featured((await readGallery({ mine: false })).published);
  const details = await Promise.all(starters.map((s) => getTemplate(s.slug, tenantId).catch(() => null)));
  const setup = new Set(details.filter((d) => d && needsSetup(d.spec)).map((d) => d!.slug));
  const hrefOf = (slug: string) => (setup.has(slug) ? templateHref(slug) : `/build?template=${encodeURIComponent(slug)}`);
  return (
    <section aria-labelledby="no-apps-heading" className="space-y-5">
      <div className="space-y-1">
        <h2 id="no-apps-heading" className="text-xl font-normal tracking-tight text-ink sm:text-2xl">
          Start with a template
        </h2>
        <p className="max-w-xl text-sm leading-relaxed text-ink-2">
          No apps yet. Pick a template to see what is in it and how to start it.
        </p>
      </div>
      {starters.length > 0 && <StarterGrid starters={starters} hrefOf={hrefOf} />}
      <ButtonLink href="/templates" variant="secondary" size="sm" className="gap-1">
        Browse all templates
        <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.8} />
      </ButtonLink>
    </section>
  );
}
