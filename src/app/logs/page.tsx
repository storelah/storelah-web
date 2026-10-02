import { CaptureLog } from "@/components/CaptureLog";
import { PageTitle } from "@/components/ui";
import { requirePageAccess } from "@/lib/access";
import { captureLog } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

/** Everything the user has said or typed, across all apps. Each row opens to its recording. */
export default async function LogsPage() {
  await requirePageAccess();
  const tenantId = await currentTenantId();
  const initial = await captureLog(tenantId);
  return (
    <div className="space-y-8">
      <PageTitle sub="Everything you have said or typed, across all your apps. Open a row to hear it again.">Logs</PageTitle>
      <CaptureLog initial={initial} />
    </div>
  );
}
