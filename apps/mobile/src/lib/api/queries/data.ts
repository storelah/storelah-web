import { useQuery } from "@tanstack/react-query";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

/** GET /api/apps/:slug/data?f=…: every overview component's data under the page filters `f`. */
export function useOverviewData(slug: string, f?: readonly string[]) {
  return useQuery({
    queryKey: qk.appData(slug, f),
    queryFn: () => apiFetch<ResponseOf<"appData">>(routes.appData(slug, { f })),
    enabled: slug !== "",
  });
}

/** GET /api/components/:id/data?f=…: one component's data under the filters `f`. */
export function useComponentData(id: string, f?: readonly string[]) {
  return useQuery({
    queryKey: qk.componentData(id, f),
    queryFn: () => apiFetch<ResponseOf<"componentData">>(routes.componentData(id, { f })),
    enabled: id !== "",
  });
}
