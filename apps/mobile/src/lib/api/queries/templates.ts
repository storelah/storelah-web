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

/** POST publish/unpublish answer `{template}` as a summary: the new status, no spec and no warnings. */
type TemplateStatusChange = ResponseOf<"templatePublish">;

/** After a template changes: the server's summary is merged over the cached detail (so the spec the preview draws
 *  and the warnings already read stay put while the status flips) and every list refetches (status, adoption
 *  counts). Nothing is cached when the detail was never opened; the next read fetches it whole. */
function templateChanged(client: QueryClient, slug: string, next?: TemplateStatusChange): Promise<void> {
  if (next) {
    client.setQueryData<TemplateDetail>(qk.template(slug), (prev) =>
      prev ? { ...prev, template: { ...prev.template, ...next.template } } : prev,
    );
  }
  return client.invalidateQueries({ queryKey: qk.templateLists });
}

/** POST /api/templates/:slug/adopt → {slug, name}: a new app from the template's structure. The apps grid and the
 *  template's adoption count refetch; the caller navigates to the new app's slug. */
export function useAdoptTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => post<ResponseOf<"templateAdopt">>(routes.templateAdopt(slug)),
    onSuccess: (_res, slug) =>
      Promise.all([client.invalidateQueries({ queryKey: qk.apps }), templateChanged(client, slug)]).then(() => {}),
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
      Promise.all([client.invalidateQueries({ queryKey: qk.apps }), templateChanged(client, slug)]).then(() => {}),
  });
}

/** POST /api/templates/:slug/publish → {template: summary}: one of the reader's own drafts into the gallery. */
export function usePublishTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => post<TemplateStatusChange>(routes.templatePublish(slug)),
    onSuccess: (res, slug) => templateChanged(client, slug, res),
  });
}

/** POST /api/templates/:slug/unpublish: back to a draft only its author sees. */
export function useUnpublishTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => post<TemplateStatusChange>(routes.templateUnpublish(slug)),
    onSuccess: (res, slug) => templateChanged(client, slug, res),
  });
}

/** DELETE /api/templates/:slug: one of the reader's own; apps already made from it stay. */
export function useDeleteTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (slug: string) => apiFetch<ResponseOf<"templateDelete">>(routes.template(slug), { method: "DELETE" }),
    onSuccess: (_res, slug) => {
      client.removeQueries({ queryKey: qk.template(slug), exact: true });
      return client.invalidateQueries({ queryKey: qk.templateLists });
    },
  });
}

/** POST /api/templates {appSlug, …} → 201 {template, warnings, skipped}: one of the reader's apps exported as a draft.
 *  A 400 carries every reason it would not make a working template in the ApiFailure's `errors`. */
export function useCreateTemplate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: RequestOf<"templateCreate">) => apiPost<ResponseOf<"templateCreate">>(routes.templates(), body),
    onSuccess: (res) => {
      client.setQueryData<TemplateDetail>(qk.template(res.template.slug), {
        template: res.template,
        warnings: res.warnings,
      });
      return client.invalidateQueries({ queryKey: qk.templateLists });
    },
  });
}
