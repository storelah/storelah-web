/**
 * Saved conversations with the builder (the home page chat). Each belongs to one signed-in user;
 * reads and writes run inside the tenant transaction, so RLS applies as everywhere else.
 */
import { and, desc, eq, sql } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import type { BuildChatMessage } from "@/lib/ai/build-chat";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isConversationId = (id: unknown): id is string => typeof id === "string" && UUID.test(id);

/** The person's first message, shortened, as the conversation's title. */
function titleOf(messages: BuildChatMessage[]): string {
  const first = messages.find((m) => m.role === "user");
  const text = first?.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim() ?? "";
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}

/** One conversation of this user, or null (also when it belongs to someone else). */
export async function getConversation(tenantId: string, userId: string, id: string) {
  if (!isConversationId(id)) return null;
  const [row] = await withTenant(tenantId, (tx) =>
    tx.select().from(t.conversations).where(and(eq(t.conversations.tenantId, tenantId), eq(t.conversations.id, id), eq(t.conversations.userId, userId))).limit(1),
  );
  return row ? { id: row.id, title: row.title, templateSlug: row.templateSlug, messages: row.messages as BuildChatMessage[] } : null;
}

/**
 * Saves the whole conversation after each reply. A conversation id owned by another user is never overwritten. The
 * base template is written with the first save only: a conversation keeps the base it started from.
 */
export async function saveConversation(tenantId: string, userId: string, id: string, messages: BuildChatMessage[], templateSlug: string | null = null) {
  if (!isConversationId(id)) return;
  await withTenant(tenantId, (tx) =>
    tx
      .insert(t.conversations)
      .values({ id, tenantId, userId, title: titleOf(messages), templateSlug, messages })
      .onConflictDoUpdate({
        target: t.conversations.id,
        set: { messages, title: titleOf(messages), updatedAt: sql`now()` },
        setWhere: and(eq(t.conversations.tenantId, tenantId), eq(t.conversations.userId, userId)),
      }),
  );
}

/** This user's latest conversations, newest first, for the list beside the chat. */
export async function listConversations(tenantId: string, userId: string, limit = 12) {
  return withTenant(tenantId, (tx) =>
    tx
      .select({ id: t.conversations.id, title: t.conversations.title, updatedAt: t.conversations.updatedAt })
      .from(t.conversations)
      .where(and(eq(t.conversations.tenantId, tenantId), eq(t.conversations.userId, userId)))
      .orderBy(desc(t.conversations.updatedAt))
      .limit(limit),
  );
}
