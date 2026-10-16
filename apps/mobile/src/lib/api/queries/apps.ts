import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AppPatchRequest, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

export type AppBundle = ResponseOf<"app">;

/** GET /api/apps: the signed-in user's apps, each with its collections. */
export function useApps() {
  return useQuery({ queryKey: qk.apps, queryFn: () => apiFetch<ResponseOf<"apps">>(routes.apps()) });
}

/** GET /api/apps/:slug: one app's bundle (collections, components, theme, views, today). */
export function useAppBundle(slug: string) {
  return useQuery({
    queryKey: qk.app(slug),
    queryFn: () => apiFetch<AppBundle>(routes.app(slug)),
    enabled: slug !== "",
  });
}

/** What the app page's palette changes: the app's colour, and whether its own page uses it. */
export type AppAppearance = Pick<AppPatchRequest, "color" | "themed">;

/**
 * PATCH /api/apps/:slug {color?, themed?} (web AppHeader `AppSettings.save`): applies at once to the cached bundle,
 * saves in the background, and puts the bundle back if the save fails. Settling refetches the bundle (its resolved
 * theme tokens) and the apps grid (the card's frame), not the app's data, which a colour does not change.
 */
export function useAppAppearance(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: AppAppearance) =>
      apiFetch<{ ok: true }>(routes.app(slug), { method: "PATCH", body: JSON.stringify(patch) }),
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: qk.app(slug), exact: true });
      const before = qc.getQueryData<AppBundle>(qk.app(slug));
      if (before) qc.setQueryData<AppBundle>(qk.app(slug), { ...before, app: { ...before.app, ...patch } });
      return { before };
    },
    onError: (_error, _patch, ctx) => {
      if (ctx?.before) qc.setQueryData(qk.app(slug), ctx.before);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: qk.app(slug), exact: true });
      void qc.invalidateQueries({ queryKey: qk.apps, exact: true });
    },
  });
}
