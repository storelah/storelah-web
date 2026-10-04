import Link from "next/link";
import { BubbleChatIcon } from "@hugeicons/core-free-icons";
import { Empty, segmented } from "@/components/ui";
import { requirePageAccess } from "@/lib/access";
import { captureLog } from "@/lib/apps";
import { listConversations } from "@/lib/conversations";
import { currentTenantId } from "@/lib/db/tenant";
import { BackButton } from "./BackButton";
import { dayLabel, groupByDay, timeOfDay } from "./days";
import { LogsFeed } from "./LogsFeed";
import { Group, Row, Tile } from "./rows";

export const dynamic = "force-dynamic";

const TABS = [
  { value: "entries", label: "Entries" },
  { value: "conversations", label: "Conversations" },
] as const;

/**
 * Everything the user has said or typed across all apps, as a notifications screen (LogsFeed), and, on the second
 * tab, their conversations with the builder: the way to reach them on a phone, where there is no sidebar.
 * The tab lives in the URL (`?tab=conversations`), so the server loads only the list on screen.
 */
export default async function LogsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const [access, { tab: rawTab }] = await Promise.all([requirePageAccess(), searchParams]);
  const tab = rawTab === "conversations" ? "conversations" : "entries";
  const tenantId = await currentTenantId();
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

      <nav aria-label="Logs" className={segmented.track}>
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={t.value === "entries" ? "/logs" : "/logs?tab=conversations"}
            aria-current={tab === t.value ? "page" : undefined}
            className={segmented.item(tab === t.value)}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "entries" ? (
        <LogsFeed initial={await captureLog(tenantId)} now={now} />
      ) : (
        <Conversations tenantId={tenantId} userId={access.userId} now={now} />
      )}
    </div>
  );
}

/** The builder conversations, newest first, in the same rows as the entries; each one reopens on the Build page. */
async function Conversations({ tenantId, userId, now }: { tenantId: string; userId: string; now: string }) {
  const conversations = await listConversations(tenantId, userId, 100);
  if (conversations.length === 0) {
    return (
      <Empty>
        <Link href="/" className="text-ink underline">
          Start a conversation with the builder
        </Link>
      </Empty>
    );
  }
  const today = new Date(now);
  return (
    <div className="space-y-6">
      {groupByDay(conversations, (c) => c.updatedAt).map((g) => (
        <Group key={g.key} label={dayLabel(g.key, today)}>
          {g.items.map((c) => (
            <li key={c.id}>
              <Row
                as="link"
                href={`/?c=${c.id}`}
                tile={<Tile tone="bg-surface-2 text-ink-2" icon={BubbleChatIcon} />}
                title={c.title || "Untitled"}
                meta={`Updated ${timeOfDay(c.updatedAt)}`}
              />
            </li>
          ))}
        </Group>
      ))}
    </div>
  );
}
