import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch, apiPost } from "../client";
import { qk } from "./keys";

export type ConnectionsData = ResponseOf<"connections">;

/**
 * GET /api/connections: the AI apps connected now and their last 20 tool calls. Read fresh each time the screen opens.
 */
export function useConnections({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.connections,
    queryFn: () => apiFetch<ConnectionsData>(routes.connections()),
    refetchOnMount: "always",
    enabled,
  });
}

/** POST /api/connections/disconnect {clientId}: the app's access ends (its next call is refused); the list refetches. */
export function useDisconnect() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (clientId: string) =>
      apiPost<ResponseOf<"connectionDisconnect">>(routes.connectionDisconnect(), { clientId }),
    onSettled: () => client.invalidateQueries({ queryKey: qk.connections }),
  });
}

/** DELETE /api/connections/activity: every recorded tool call of this person goes; the list refetches. */
export function useClearActivity() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<ResponseOf<"connectionActivityClear">>(routes.connectionActivity(), { method: "DELETE" }),
    onSettled: () => client.invalidateQueries({ queryKey: qk.connections }),
  });
}
