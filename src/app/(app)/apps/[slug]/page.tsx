import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { AppView } from "@/components/AppView";
import { DeleteAppSection } from "@/components/DeleteAppSection";
import { DesignViewBox } from "@/components/DesignViewBox";
import { PublishTemplateSection } from "@/components/PublishTemplateSection";
import { SchemaEditor } from "@/components/SchemaEditor";
import { DataTables } from "@/components/renderer/DataTables";
import { Renderer } from "@/components/renderer/Renderer";
import { OVERVIEW_TYPES } from "@/lib/registry/components";
import { captureLog, getAppBundle } from "@/lib/apps";
import { parsePageFilters } from "@/lib/page-filters";
import { requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { activeTheme, themeCss } from "@/lib/themes";
import { APP_VIEWS, type AppViewName } from "@/lib/views";
import { isLayoutFixed } from "@storelah/shared/templates/spec";
import { NotificationsFeed } from "../../notifications/NotificationsFeed";

export const dynamic = "force-dynamic";

/**
 * What was said or typed into this app: the Notifications list for this app alone (NotificationsFeed with `appId`, as
 * the Expo app's Recordings is its Notifications feed with `app`), so a row reads and opens the same in both places.
 */
async function Recordings({ tenantId, appId }: { tenantId: string; appId: string }) {
  // One clock for the render, so "Today" and "Yesterday" are worked out once, on the server.
  const now = new Date().toISOString();
  return <NotificationsFeed initial={await captureLog(tenantId, { appId })} now={now} appId={appId} />;
}

/**
 * Frame 3: the app's data, with the floating record button.
 * Only the structure (collections, fields, component configs) is loaded here. Record data is
 * fetched per component by the Renderer, and only for the view named in `?view=`.
 *
 * `?f=` (repeatable) holds the page filters, e.g. `?f=category:food&f=category:transport&f=paid:true`; the format is
 * documented in src/lib/page-filters.ts. Invalid ones are dropped. Each card applies only its own collection's.
 */
export default async function AppPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ view?: string | string[]; f?: string | string[] }>;
}) {
  const [{ slug }, { view: rawView, f: rawFilters }] = await Promise.all([params, searchParams]);
  await requirePageAccess();
  const tenantId = await currentTenantId();
  const bundle = await getAppBundle(tenantId, slug);
  if (!bundle) notFound();
  const view: AppViewName = APP_VIEWS.find((v) => v === rawView) ?? "overview";
  const filters = parsePageFilters(rawFilters, bundle.collections);

  const theme = activeTheme(bundle.app);
  // The app's structure is its template's: nothing to design, no columns to edit, nothing to publish.
  const fixed = isLayoutFixed(bundle.app.config);

  return (
    <div className="space-y-6">
      {/* The app's colour palette: re-declares the solid tokens (buttons, tabs) for the page content while this page is mounted. The header is not affected. */}
      {theme && <style>{themeCss(theme)}</style>}
      <AppHeader app={bundle.app} />
      <AppView appId={bundle.app.id} view={view}>
        {view === "overview" && (
          <>
            <Renderer tenantId={tenantId} bundle={bundle} types={OVERVIEW_TYPES} filters={filters} />
            {!fixed && <DesignViewBox slug={bundle.app.slug} />}
          </>
        )}
        {view === "data" && <DataTables tenantId={tenantId} bundle={bundle} />}
        {view === "recordings" && (
          // The Notifications page's width: the rows are drawn for that measure.
          <div className="max-w-2xl">
            <Suspense fallback={<div className="surface h-40 animate-pulse" aria-hidden />}>
              <Recordings tenantId={tenantId} appId={bundle.app.id} />
            </Suspense>
          </div>
        )}
        {view === "structure" && (
          <div className="space-y-6">
            {!fixed && <SchemaEditor bundle={bundle} />}
            {!fixed && <PublishTemplateSection app={bundle.app} />}
            <DeleteAppSection app={bundle.app} />
          </div>
        )}
      </AppView>
    </div>
  );
}
