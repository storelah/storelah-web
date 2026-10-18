import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import { Settings01Icon } from "@hugeicons/core-free-icons";
import { getAccess } from "@/lib/access";
import { captureLog } from "@/lib/apps";
import { currentTenantId } from "@/lib/db/tenant";
import { NotificationsFeed } from "./NotificationsFeed";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Notifications · storelah" };

/**
 * Everything the user has said or typed across all apps, as a notifications screen (NotificationsFeed). The page was
 * called Logs: /logs still lands here, with its query (next.config.ts). Conversations live on /chats.
 * `?entry=<capture id>` opens that entry. At the top right the gear opens Settings (/profile), which holds everything
 * that is not one of the bar's three places, so the account (and Log out) is always reachable on a phone.
 */
export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[]; entry?: string | string[] }> }) {
  const [access, { tab, entry }] = await Promise.all([getAccess(), searchParams]);
  // Old links to the conversations tab now go to their own page.
  if (tab === "conversations") redirect("/chats");
  // Without a member (a session that ended since the layout's gate let them in) there is no workspace: the feed shows empty.
  const tenantId = access.signedIn && access.admitted ? await currentTenantId() : null;
  // One clock for the render, so "Today" and "Yesterday" are worked out once, on the server.
  const now = new Date().toISOString();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-normal tracking-tight text-ink sm:text-4xl">Notifications</h1>
        {access.signedIn && (
          <Link
            href="/profile"
            aria-label="Settings"
            title="Settings"
            className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-ink-2 outline-none transition hover:bg-surface hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2"
          >
            <HugeiconsIcon icon={Settings01Icon} size={22} strokeWidth={1.8} />
          </Link>
        )}
      </div>
      <NotificationsFeed entry={typeof entry === "string" ? entry : null} initial={tenantId ? await captureLog(tenantId) : { rows: [], nextCursor: null }} now={now} />
    </div>
  );
}
