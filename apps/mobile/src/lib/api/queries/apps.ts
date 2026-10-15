import { useQuery } from "@tanstack/react-query";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

/** GET /api/apps: the signed-in user's apps, each with its collections. */
export function useApps() {
  return useQuery({ queryKey: qk.apps, queryFn: () => apiFetch<ResponseOf<"apps">>(routes.apps()) });
}

/** GET /api/apps/:slug: one app's bundle (collections, components, theme, views, today). */
export function useAppBundle(slug: string) {
  return useQuery({
    queryKey: qk.app(slug),
    queryFn: () => apiFetch<ResponseOf<"app">>(routes.app(slug)),
    enabled: slug !== "",
  });
}
