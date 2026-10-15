import { useQuery } from "@tanstack/react-query";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

export type ConversationsPage = ResponseOf<"conversations">;
export type Conversation = ResponseOf<"conversation">;

/** GET /api/conversations: the signed-in user's chats with the builder, newest first. */
export function useConversations() {
  return useQuery({ queryKey: qk.conversations, queryFn: () => apiFetch<ConversationsPage>(routes.conversations()) });
}

/** GET /api/conversations/:id: one chat with its messages, to reopen it in the builder (`storelah://build?c=`). A chat
 *  that is gone (or someone else's) is a 404, which is final: the build screen starts a new chat instead. */
export function useConversation(id: string | null | undefined) {
  const key = id ?? "";
  return useQuery({
    queryKey: qk.conversation(key),
    queryFn: () => apiFetch<Conversation>(routes.conversation(key)),
    enabled: key !== "",
    // The chat screen owns the messages once open; a refetch mid-chat would reset them.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
}
