import { useQuery } from "@tanstack/react-query";

import type { MeResponse } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

/** GET /api/me: who is signed in, whether they are admitted, read-only, and their usage. 401 when signed out. */
export function useMe() {
  return useQuery({ queryKey: qk.me, queryFn: () => apiFetch<MeResponse>(routes.me()) });
}
