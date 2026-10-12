import { redirect } from "next/navigation";
import { pageMember } from "@/lib/access";
import { captureLog } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";
import { BackButton } from "./BackButton";
import { LogsFeed } from "./LogsFeed";

export const dynamic = "force-dynamic";

/**
 * Everything the user has said or typed across all apps, as a notifications screen (LogsFeed). Conversations live on
 * /chats. `?entry=<capture id>` (the sidebar's recent logs) opens that entry.
 */
export default async function LogsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[]; entry?: string | string[] }> }) {
  const [member, { tab, entry }] = await Promise.all([pageMember(), searchParams]);
  // Old links to the conversations tab now go to their own page.
  if (tab === "conversations") redirect("/chats");
  // A visitor has no workspace: the feed shows empty.
  const tenantId = member ? await currentTenantId() : null;
  // One clock for the render, so "Today" and "Yesterday" are worked out once, on the server.
  const now = new Date().toISOString();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center gap-1">
        <span className="sm:hidden">
          <BackButton />
        </span>
        <h1 className="text-2xl font-normal tracking-tight text-ink sm:text-4xl">Logs</h1>
      </div>
      <LogsFeed entry={typeof entry === "string" ? entry : null} initial={tenantId ? await captureLog(tenantId) : { rows: [], nextCursor: null }} now={now} />
    </div>
  );
}
