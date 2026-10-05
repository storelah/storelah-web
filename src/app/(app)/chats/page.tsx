import Link from "next/link";
import { BubbleChatIcon } from "@hugeicons/core-free-icons";
import { Empty } from "@/components/ui";
import { requirePageAccess } from "@/lib/access";
import { listConversations } from "@/lib/conversations";
import { currentTenantId } from "@/lib/db/tenant";
import { BackButton } from "../logs/BackButton";
import { dayLabel, groupByDay, timeOfDay } from "../logs/days";
import { Group, Row, Tile } from "../logs/rows";

export const dynamic = "force-dynamic";

/**
 * The user's conversations with the builder, newest first, in the same rows as the Logs page; each one reopens on the
 * Build page. The phone's tab bar links here (there is no sidebar on a phone); the sidebar's collapsed chat icon too.
 */
export default async function ChatsPage() {
  const access = await requirePageAccess();
  const tenantId = await currentTenantId();
  const conversations = await listConversations(tenantId, access.userId, 100);
  const today = new Date();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center gap-1">
        <span className="sm:hidden">
          <BackButton />
        </span>
        <h1 className="text-2xl font-normal tracking-tight text-ink sm:text-4xl">Chats</h1>
      </div>
      {conversations.length === 0 ? (
        <Empty>
          <Link href="/" className="text-ink underline">
            Start a conversation with the builder
          </Link>
        </Empty>
      ) : (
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
      )}
    </div>
  );
}
