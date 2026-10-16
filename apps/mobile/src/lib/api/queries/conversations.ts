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
    // Read once per opening. While the chat is open it owns the messages (each reply streams in on screen), so the copy
    // is not read again; once Build closes the copy is dropped, so a chat reopened later is read afresh with every reply
    // since (the server saves the conversation as each one ends), never shown from an older copy. For the same reason it
    // is never saved to the phone (lib/api/persister): a copy put back at the next launch would never be read again.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    meta: { persist: false },
  });
}
