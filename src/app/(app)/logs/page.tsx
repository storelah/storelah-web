import Link from "next/link";
import { redirect } from "next/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import { Settings01Icon } from "@hugeicons/core-free-icons";
import { getAccess } from "@/lib/access";
import { captureLog } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";
import { LogsFeed, LogsIconsHelp } from "./LogsFeed";

export const dynamic = "force-dynamic";

/**
 * Everything the user has said or typed across all apps, as a notifications screen (LogsFeed). Conversations live on
 * /chats. `?entry=<capture id>` opens that entry. At the top right, the "i" explains the rows' icons (LogsIconsHelp)
 * and the gear opens Settings (/profile), which holds everything that is not one of the bar's three places. Both show
 * for anyone signed in, also before the pre-release code, so the account (and Log out) is always reachable on a phone.
 */
export default async function LogsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[]; entry?: string | string[] }> }) {
  const [access, { tab, entry }] = await Promise.all([getAccess(), searchParams]);
  // Old links to the conversations tab now go to their own page.
  if (tab === "conversations") redirect("/chats");
  // A visitor (signed out, or without the pre-release code) has no workspace: the feed shows empty.
  const tenantId = access.signedIn && access.admitted ? await currentTenantId() : null;
  // One clock for the render, so "Today" and "Yesterday" are worked out once, on the server.
  const now = new Date().toISOString();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-normal tracking-tight text-ink sm:text-4xl">Logs</h1>
        {access.signedIn && (
          <div className="-mr-2 flex items-center">
            <LogsIconsHelp />
            <Link
              href="/profile"
              aria-label="Settings"
              title="Settings"
              className="flex h-10 w-10 items-center justify-center rounded-full text-ink-2 outline-none transition hover:bg-surface hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2"
            >
              <HugeiconsIcon icon={Settings01Icon} size={22} strokeWidth={1.8} />
            </Link>
          </div>
        )}
      </div>
      <LogsFeed entry={typeof entry === "string" ? entry : null} initial={tenantId ? await captureLog(tenantId) : { rows: [], nextCursor: null }} now={now} />
    </div>
  );
}
