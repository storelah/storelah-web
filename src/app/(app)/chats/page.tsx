import Link from "next/link";
import { BubbleChatIcon } from "@hugeicons/core-free-icons";
import { NothingYet } from "@/components/ui";
import { pageMember } from "@/lib/access";
import { listConversations } from "@/lib/conversations";
import { currentTenantId } from "@/lib/db/tenant";
import { BackButton } from "../notifications/BackButton";
import { dayLabel, groupByDay, timeOfDay } from "../notifications/days";
import { Group, Row, Tile } from "../notifications/rows";

export const dynamic = "force-dynamic";

/**
 * The user's conversations with the builder, newest first, in the same rows as the Notifications page; each one reopens on the
 * Build page. Reached from the Profile page (the Profile tab in the bottom bar).
 */
export default async function ChatsPage() {
  // Without a member (a session that ended since the layout's gate let them in) the list shows empty.
  const member = await pageMember();
  const conversations = member ? await listConversations(await currentTenantId(), member.userId, 100) : [];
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
        <NothingYet>
          Your chats with the builder will be listed here.{" "}
          <Link href="/build" className="text-ink underline underline-offset-2">
            Start one
          </Link>
        </NothingYet>
      ) : (
        <div className="space-y-6">
          {groupByDay(conversations, (c) => c.updatedAt).map((g) => (
            <Group key={g.key} label={dayLabel(g.key, today)}>
              {g.items.map((c) => (
                <li key={c.id}>
                  <Row
                    as="link"
                    href={`/build?c=${c.id}`}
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
