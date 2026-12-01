import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import type { RequestOf, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch, apiPost } from "../client";
import { qk } from "./keys";

export type TemplatesList = ResponseOf<"templates">;
export type TemplateDetail = ResponseOf<"template">;

/** GET /api/templates[?detail=1]: the published gallery (`templates`) and the reader's own (`mine`); `detail` adds
 *  each one's spec, for drawing the preview thumbs on the phone. */
export function useTemplates(o: { detail?: boolean } = {}) {
  const detail = o.detail ?? false;
  return useQuery({
    queryKey: qk.templateList({ detail }),
    queryFn: () => apiFetch<TemplatesList>(routes.templates({ detail })),
  });
}

/**
 * GET /api/templates/:slug: one template with its spec, the build rules it does not follow (`warnings`), and the
 * reader's app set up from it (`yours`), if any.
 */
export function useTemplate(slug: string) {
  return useQuery({
    queryKey: qk.template(slug),
    queryFn: () => apiFetch<TemplateDetail>(routes.template(slug)),
    enabled: slug !== "",
  });
}

const post = <T>(path: string) => apiFetch<T>(path, { method: "POST" });

/**
 * After an app is made from a template: the apps, Home's posters and lines (GET /api/home/now holds the new app's card;
 * Home stays mounted under the template's screens, so nothing else reads it again and its poster stood blank until a
 * relaunch) and every list (its adoption count).
 */
function appMade(client: QueryClient): Promise<void> {
  return Promise.all([
    client.invalidateQueries({ queryKey: qk.apps }),
    client.invalidateQueries({ queryKey: qk.homeNow }),
    client.invalidateQueries({ queryKey: qk.templateLists }),
  ]).then(() => {});
}

/** POST /api/templates/:slug/adopt → {slug, name}: a new app from the template's structure. The apps list, Home and
 *  the template's adoption count refetch; the caller navigates to the new app's slug. */
export function useAdoptTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => post<ResponseOf<"templateAdopt">>(routes.templateAdopt(slug)),
    onSuccess: () => appMade(client),
  });
}

/**
 * POST /api/templates/:slug/setup → {slug, name}: a new app from a template's setup answers. Sent twice with the same
 * client key, it answers with the app it already made. A template the reader already set up is refused (409): see
 * `yoursNow`.
 */
export function useTemplateSetup(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: RequestOf<"templateSetup">) =>
      apiPost<ResponseOf<"templateSetup">>(routes.templateSetup(slug), body),
    onSuccess: () =>
      Promise.all([appMade(client), client.invalidateQueries({ queryKey: qk.template(slug) })]).then(() => {}),
  });
}

/** The reader's app set up from this template, read afresh (after a refusal), or null when they have none or it fails. */
export async function yoursNow(client: QueryClient, slug: string): Promise<{ slug: string; name: string } | null> {
  const detail = await client
    .fetchQuery({
      queryKey: qk.template(slug),
      queryFn: () => apiFetch<TemplateDetail>(routes.template(slug)),
      staleTime: 0,
    })
    .catch(() => null);
  return detail?.yours ?? null;
}
