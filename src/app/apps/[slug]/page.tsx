import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { AppView } from "@/components/AppView";
import { CaptureLog } from "@/components/CaptureLog";
import { DeleteAppSection } from "@/components/DeleteAppSection";
import { DesignViewBox } from "@/components/DesignViewBox";
import { SchemaEditor } from "@/components/SchemaEditor";
import { DataTables } from "@/components/renderer/DataTables";
import { Renderer } from "@/components/renderer/Renderer";
import { captureLog, getAppBundle } from "@/lib/apps";
import { requirePageAccess } from "@/lib/access";
import { currentTenantId } from "@/lib/db/tenant";
import { activeTheme, themeCss } from "@/lib/themes";
import { APP_VIEWS, type AppViewName } from "@/lib/views";

export const dynamic = "force-dynamic";

async function Recordings({ tenantId, appId }: { tenantId: string; appId: string }) {
  return <CaptureLog initial={await captureLog(tenantId, { appId })} appId={appId} />;
}

/**
 * Frame 3: the app's data, with the floating record button.
 * Only the structure (collections, fields, component configs) is loaded here. Record data is
 * fetched per component by the Renderer, and only for the view named in `?view=`.
 */
export default async function AppPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ view?: string | string[] }> }) {
  const [{ slug }, { view: rawView }] = await Promise.all([params, searchParams]);
  await requirePageAccess();
  const tenantId = await currentTenantId();
  const bundle = await getAppBundle(tenantId, slug);
  if (!bundle) notFound();
  const view: AppViewName = APP_VIEWS.find((v) => v === rawView) ?? "overview";

  const theme = activeTheme(bundle.app);

  return (
    <div className="space-y-6">
      {/* The app's colour palette: re-declares the solid tokens (buttons, tabs) for the page content while this page is mounted. The header is not affected. */}
      {theme && <style>{themeCss(theme)}</style>}
      <AppHeader app={bundle.app} />
      <AppView appId={bundle.app.id} view={view}>
        {view === "overview" && (
          <>
            <Renderer tenantId={tenantId} bundle={bundle} types={["summary_card", "chart", "calendar", "custom", "code"]} />
            <DesignViewBox slug={bundle.app.slug} />
          </>
        )}
        {view === "data" && <DataTables tenantId={tenantId} bundle={bundle} />}
        {view === "recordings" && (
          <Suspense fallback={<div className="surface h-40 animate-pulse" aria-hidden />}>
            <Recordings tenantId={tenantId} appId={bundle.app.id} />
          </Suspense>
        )}
        {view === "structure" && (
          <div className="space-y-6">
            <SchemaEditor bundle={bundle} />
            <DeleteAppSection app={bundle.app} />
          </div>
        )}
      </AppView>
    </div>
  );
}
