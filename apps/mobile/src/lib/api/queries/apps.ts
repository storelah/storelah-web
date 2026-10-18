import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import type { AppPatchRequest, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

export type AppBundle = ResponseOf<"app">;

/** GET /api/apps: the signed-in user's apps, each with its collections. */
export function useApps() {
  return useQuery({ queryKey: qk.apps, queryFn: () => apiFetch<ResponseOf<"apps">>(routes.apps()) });
}

/**
 * Pull to refresh on the Apps grid: refetches GET /api/apps (an app built, renamed or deleted on the web), and only
 * it, not the bundles under it. `refreshing` holds the spinner until the answer lands or fails.
 */
export function useRefreshApps() {
  const qc = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(() => {
    setRefreshing(true);
    void qc.invalidateQueries({ queryKey: qk.apps, exact: true }).finally(() => setRefreshing(false));
  }, [qc]);
  return { refreshing, refresh };
}

/** GET /api/apps/:slug: one app's bundle (collections, components, theme, views, today). */
export function useAppBundle(slug: string) {
  return useQuery({
    queryKey: qk.app(slug),
    queryFn: () => apiFetch<AppBundle>(routes.app(slug)),
    enabled: slug !== "",
  });
}

/**
 * GET /api/apps/:slug/spec: the app as a template spec (its tables, Overview and colour), which Build's finished-app
 * card draws from sample entries, as the web's NewAppCard does. A 404 means the app is gone (deleted since).
 */
export function useAppSpec(slug: string) {
  return useQuery({
    queryKey: qk.appSpec(slug),
    queryFn: () => apiFetch<ResponseOf<"appSpec">>(routes.appSpec(slug)),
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

/** What the identity editor changes: how the app appears on the home screen. */
export type AppIdentity = { name: string; icon: string };

/**
 * PATCH /api/apps/:slug {name, icon} (web AppIdentityEditor): the sheet waits for the server (a name it refuses keeps
 * the sheet open with the reason), then the cached bundle and the apps grid take the new name and icon at once and
 * refetch behind it.
 */
export function useAppIdentity(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (identity: AppIdentity) =>
      apiFetch<ResponseOf<"appPatch">>(routes.app(slug), { method: "PATCH", body: JSON.stringify(identity) }),
    onSuccess: (_res, identity) => {
      // The server folds runs of spaces; the refetch below brings its exact spelling.
      const name = identity.name.trim().replace(/\s+/g, " ");
      qc.setQueryData<AppBundle>(qk.app(slug), (b) => (b ? { ...b, app: { ...b.app, name, icon: identity.icon } } : b));
      qc.setQueryData<ResponseOf<"apps">>(qk.apps, (list) =>
        list
          ? { ...list, apps: list.apps.map((a) => (a.slug === slug ? { ...a, name, icon: identity.icon } : a)) }
          : list,
      );
      void qc.invalidateQueries({ queryKey: qk.app(slug), exact: true });
      void qc.invalidateQueries({ queryKey: qk.apps, exact: true });
    },
  });
}

/** DELETE /api/apps/:slug {name}: the server deletes only when `name` is the app's name exactly. */
const deleteAppRequest = (slug: string, name: string) =>
  apiFetch<ResponseOf<"appDelete">>(routes.app(slug), { method: "DELETE", body: JSON.stringify({ name }) });

/**
 * DELETE /api/apps/:slug {name} (web DeleteAppSection): the server deletes only when `name` is the app's name exactly.
 * Afterwards the app leaves the apps grid (which refetches) and the capture logs refetch; the caller leaves the page.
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

/**
 * DELETE /api/apps/:slug {name} from the apps grid's edit mode (web AppsGrid `remove`): the app leaves the grid at once
 * and the request runs behind it. If the server refuses, the app goes back where it was (only that app: another delete
 * that succeeded meanwhile stays done) and the caller says why.
 */
export function useRemoveApp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ slug, name }: { slug: string; name: string }) => deleteAppRequest(slug, name),
    onMutate: async ({ slug }) => {
      await qc.cancelQueries({ queryKey: qk.apps, exact: true });
      const list = qc.getQueryData<ResponseOf<"apps">>(qk.apps);
      const index = list?.apps.findIndex((a) => a.slug === slug) ?? -1;
      const app = index >= 0 ? list!.apps[index] : undefined;
      if (list && app)
        qc.setQueryData<ResponseOf<"apps">>(qk.apps, { ...list, apps: list.apps.filter((a) => a !== app) });
      return { app, index };
    },
    onError: (_error, _vars, ctx) => {
      const app = ctx?.app;
      if (!app) return;
      qc.setQueryData<ResponseOf<"apps">>(qk.apps, (list) => {
        if (!list || list.apps.some((a) => a.slug === app.slug)) return list;
        const apps = [...list.apps];
        apps.splice(Math.min(ctx.index, apps.length), 0, app);
        return { ...list, apps };
      });
    },
    onSuccess: (_res, { slug }) => {
      qc.removeQueries({ queryKey: qk.app(slug) });
      // Every capture log may list the app's recordings.
      void qc.invalidateQueries({ queryKey: qk.captureLogs });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: qk.apps, exact: true }),
  });
}
