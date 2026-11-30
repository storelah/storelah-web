import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AppPatchRequest, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

export type AppBundle = ResponseOf<"app">;

/** GET /api/apps: the signed-in user's apps, each with its collections. */
export function useApps({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: qk.apps, queryFn: () => apiFetch<ResponseOf<"apps">>(routes.apps()), enabled });
}

/** GET /api/apps/:slug: one app's bundle (collections, components, theme, views, today). */
export const appBundleQuery = (slug: string) => ({
  queryKey: qk.app(slug),
  queryFn: () => apiFetch<AppBundle>(routes.app(slug)),
});

export function useAppBundle(slug: string) {
  return useQuery({ ...appBundleQuery(slug), enabled: slug !== "" });
}

/** Several apps' bundles, in the order of `slugs`: Home's money apps, whose "Add a spend" draws from their tables. */
export function useAppBundles(slugs: readonly string[]) {
  return useQueries({ queries: slugs.map(appBundleQuery) });
}

/** What the app page's palette changes: the app's colour, and whether its own page uses it. */
export type AppAppearance = Pick<AppPatchRequest, "color" | "themed">;

/**
 * PATCH /api/apps/:slug {color?, themed?} (web AppHeader `AppSettings.save`): applies at once to the cached bundle,
 * saves in the background, and puts the bundle back if the save fails. Settling refetches the bundle (its resolved
 * theme tokens) and the apps list, not the app's data, which a colour does not change.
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

/** What the identity editor changes: the app's name. Mobile never sends an icon, so the stored one stays as it is. */
export type AppIdentity = { name: string };

/**
 * PATCH /api/apps/:slug {name} (web AppIdentityEditor): the sheet waits for the server (a name it refuses keeps the
 * sheet open with the reason), then the cached bundle and the apps list take the new name at once and refetch behind it.
 */
export function useAppIdentity(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (identity: AppIdentity) =>
      apiFetch<ResponseOf<"appPatch">>(routes.app(slug), { method: "PATCH", body: JSON.stringify(identity) }),
    onSuccess: (_res, identity) => {
      // The server folds runs of spaces; the refetch below brings its exact spelling.
      const name = identity.name.trim().replace(/\s+/g, " ");
      qc.setQueryData<AppBundle>(qk.app(slug), (b) => (b ? { ...b, app: { ...b.app, name } } : b));
      qc.setQueryData<ResponseOf<"apps">>(qk.apps, (list) =>
        list ? { ...list, apps: list.apps.map((a) => (a.slug === slug ? { ...a, name } : a)) } : list,
      );
      void qc.invalidateQueries({ queryKey: qk.app(slug), exact: true });
      void qc.invalidateQueries({ queryKey: qk.apps, exact: true });
    },
  });
}

/** DELETE /api/apps/:slug {name}: the server deletes only when `name` is the app's name exactly. */
export const deleteAppRequest = (slug: string, name: string) =>
  apiFetch<ResponseOf<"appDelete">>(routes.app(slug), { method: "DELETE", body: JSON.stringify({ name }) });

/**
 * DELETE /api/apps/:slug {name} (web DeleteAppSection): the server deletes only when `name` is the app's name exactly.
 * Afterwards the app leaves Home (the list refetches) and the capture logs refetch; the caller leaves the page.
 * The app's own cache is left alone, so the page draws what it had while it closes, and is collected after.
 */
export function useDeleteApp(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => deleteAppRequest(slug, name),
    onSuccess: () => {
      qc.setQueryData<ResponseOf<"apps">>(qk.apps, (list) =>
        list ? { ...list, apps: list.apps.filter((a) => a.slug !== slug) } : list,
      );
      void qc.invalidateQueries({ queryKey: qk.apps, exact: true });
      // Every capture log may list the app's recordings, and the templates made from it keep their own copy.
      void qc.invalidateQueries({ queryKey: qk.captureLogs });
    },
  });
}
