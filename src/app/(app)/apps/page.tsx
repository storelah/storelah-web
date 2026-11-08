import type { Metadata } from "next";
import { ButtonLink, PageTitle } from "@/components/ui";
import { AppCards } from "@/components/AppCards";
import { NewAppButton } from "@/components/NewAppButton";
import { DockSlot } from "@/components/DockSlot";
import { featured, readGallery } from "@/components/templates/gallery";
import { templateHref } from "@/components/templates/links";
import { StarterGrid } from "@/components/templates/StarterCard";
import { listApps } from "@/lib/apps";
import { requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";

export const metadata: Metadata = { title: "Apps" };

export const dynamic = "force-dynamic";

export default async function AppsPage() {
  // The page gates itself: the layout's gate does not run again on a client-side navigation.
  await requirePageAccess();
  const tenantId = await currentTenantId();
  const apps = await listApps(tenantId);
  return (
    <div className="space-y-10">
      <div className="flex items-center justify-between gap-4">
        <PageTitle>Your apps</PageTitle>
        <NewAppButton className="sm:hidden" />
        <ButtonLink href="/templates" variant="secondary" className="max-sm:hidden">
          + New app
        </ButtonLink>
      </div>
      {apps.length === 0 ? (
        <NoAppsYet />
      ) : (
        // A horizontal card per app: its screen as it opens, then its name (AppCards).
        <AppCards apps={apps} />
      )}
      {/* The record button on a computer screen (phones always have it in the tab bar). No appId: the decision model
          picks the app too, and the entry flies into its card. */}
      {apps.length > 0 && <DockSlot />}
    </div>
  );
}

/**
 * No apps yet (a new account): Storelah's featured templates, Expenses and To-do, each opening its template page
 * (Expenses' says to set it up in the Storelah app). The page's "New app" button is the way to the gallery.
 */
async function NoAppsYet() {
  const starters = featured((await readGallery()).published);
  return (
    <section aria-labelledby="no-apps-heading" className="space-y-5">
      <div className="space-y-1">
        <h2 id="no-apps-heading" className="text-xl font-normal tracking-tight text-ink sm:text-2xl">
          Start with a template
        </h2>
        <p className="max-w-xl text-sm leading-relaxed text-ink-2">No apps yet.</p>
      </div>
      {starters.length > 0 && <StarterGrid starters={starters} hrefOf={templateHref} />}
    </section>
  );
}
