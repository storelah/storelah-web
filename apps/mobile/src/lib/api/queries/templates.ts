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

/** GET /api/templates/:slug: one template with its spec and the build rules it does not follow (`warnings`). */
export function useTemplate(slug: string) {
  return useQuery({
    queryKey: qk.template(slug),
    queryFn: () => apiFetch<TemplateDetail>(routes.template(slug)),
    enabled: slug !== "",
  });
}

const post = <T>(path: string) => apiFetch<T>(path, { method: "POST" });

/** After an app is made from a template: every list refetches (its adoption count). */
function templateChanged(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: qk.templateLists });
}

/** POST /api/templates/:slug/adopt → {slug, name}: a new app from the template's structure. The apps list and the
 *  template's adoption count refetch; the caller navigates to the new app's slug. */
export function useAdoptTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => post<ResponseOf<"templateAdopt">>(routes.templateAdopt(slug)),
    onSuccess: () =>
      Promise.all([client.invalidateQueries({ queryKey: qk.apps }), templateChanged(client)]).then(() => {}),
  });
}

/**
 * POST /api/templates/:slug/setup → {slug, name}: a new app from a template's setup answers. Sent twice with the same
 * client key, it answers with the app it already made.
 */
export function useTemplateSetup(slug: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: RequestOf<"templateSetup">) =>
      apiPost<ResponseOf<"templateSetup">>(routes.templateSetup(slug), body),
    onSuccess: () =>
      Promise.all([client.invalidateQueries({ queryKey: qk.apps }), templateChanged(client)]).then(() => {}),
  });
}
