import { useQuery } from "@tanstack/react-query";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";
import type { BlocksData, BlocksPage } from "@storelah/shared/records/component-data";

import { apiFetch } from "../client";
import { qk } from "./keys";

/**
 * GET /api/apps/:slug/data?f=…: every overview component's data under the page filters `f`. While new filters load,
 * the same app's previous data stays as placeholder (`isPlaceholderData`), so the cards the filters do not touch keep
 * drawing; another app's data never stands in. `surface: "home"` asks for Home's cards only, each `blocks` card with
 * its current page.
 */
export function useOverviewData(
  slug: string,
  f?: readonly string[],
  { enabled = true, surface }: { enabled?: boolean; surface?: "home" } = {},
) {
  return useQuery({
    queryKey: qk.appData(slug, f, surface),
    queryFn: () => apiFetch<ResponseOf<"appData">>(routes.appData(slug, { f, surface })),
    enabled: enabled && slug !== "",
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1] === slug ? previous : undefined),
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

/**
 * GET /api/components/:id/data?page=…: one page of a `blocks` card's pager, past the current page and its neighbours the
 * batch already sent. For useQuery, and for a tap that has to wait for its page.
 */
export const blocksPageQuery = (slug: string, id: string, key: number | string) => ({
  queryKey: qk.blocksPage(slug, id, key),
  queryFn: async (): Promise<BlocksPage> => {
    const res = await apiFetch<ResponseOf<"componentData">>(routes.componentData(id, { page: key }));
    const page = (res.data as BlocksData).pages?.[String(key)];
    if (!page) throw new Error(`No page ${key}`);
    return page;
  },
});

export function useBlocksPage(slug: string, id: string, key: number | string, { enabled }: { enabled: boolean }) {
  return useQuery({ ...blocksPageQuery(slug, id, key), enabled });
}
