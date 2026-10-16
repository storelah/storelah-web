import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { ComponentOrderRequest, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import type { AppBundle } from "./apps";
import { qk } from "./keys";

type Comp = AppBundle["components"][number];

/**
 * The bundle's components with the ones in `ids` put in that order, each into one of the places they held between
 * them: the components left out (forms folded into their table, other views') keep their places.
 */
export function placeInOrder(components: Comp[], ids: readonly string[]): Comp[] {
  const moved = new Set(ids);
  const byId = new Map(components.map((c) => [c.id, c]));
  const queue = ids.flatMap((id) => byId.get(id) ?? []);
  return components.map((c) => (moved.has(c.id) ? (queue.shift() ?? c) : c));
}

/**
 * PUT /api/apps/:slug/components/order {ids} (web SortableBento `onDragEnd`): the Overview's tiles in the order they
 * were dragged into. The cached bundle takes the order at once and puts the old one back if the save fails; settling
 * refetches the bundle.
 */
export function useComponentOrder(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => {
      const body: ComponentOrderRequest = { ids };
      return apiFetch<ResponseOf<"componentOrder">>(routes.componentOrder(slug), {
        method: "PUT",
        body: JSON.stringify(body),
      });
    },
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: qk.app(slug), exact: true });
      const before = qc.getQueryData<AppBundle>(qk.app(slug));
      if (before)
        qc.setQueryData<AppBundle>(qk.app(slug), { ...before, components: placeInOrder(before.components, ids) });
      return { before };
    },
    onError: (_error, _ids, ctx) => {
      if (ctx?.before) qc.setQueryData(qk.app(slug), ctx.before);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: qk.app(slug), exact: true }),
  });
}

/**
 * DELETE /api/components/:id (web ComponentMenu `remove`): the component comes off the app's page; its table and
 * entries are kept. Waits for the server, then drops it from the cached bundle and refetches the bundle and its data.
 */
export function useDeleteComponent(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<ResponseOf<"componentDelete">>(routes.component(id), { method: "DELETE" }),
    onSuccess: (_res, id) => {
      qc.setQueryData<AppBundle>(qk.app(slug), (b) =>
        b ? { ...b, components: b.components.filter((c) => c.id !== id) } : b,
      );
      qc.removeQueries({ queryKey: qk.component(id) });
      void qc.invalidateQueries({ queryKey: qk.app(slug) });
    },
  });
}
