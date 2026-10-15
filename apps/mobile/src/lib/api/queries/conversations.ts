import { useQuery } from "@tanstack/react-query";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

export type ConversationsPage = ResponseOf<"conversations">;

/** GET /api/conversations: the signed-in user's chats with the builder, newest first. */
export function useConversations() {
  return useQuery({ queryKey: qk.conversations, queryFn: () => apiFetch<ConversationsPage>(routes.conversations()) });
}
