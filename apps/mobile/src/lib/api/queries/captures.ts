import { useInfiniteQuery, type InfiniteData } from "@tanstack/react-query";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { apiFetch } from "../client";
import { qk } from "./keys";

export type CapturesPage = ResponseOf<"captures">;

/** GET /api/captures?cursor=&app=: the capture log, newest first, one cursor page at a time. */
export function useCaptures(o: { app?: string | null } = {}) {
  const app = o.app ?? null;
  return useInfiniteQuery({
    queryKey: qk.captures({ app }),
    queryFn: ({ pageParam }) => apiFetch<CapturesPage>(routes.captures({ cursor: pageParam, app })),
    initialPageParam: null as string | null,
    getNextPageParam: (p: CapturesPage) => p.nextCursor,
  });
}

/** The server's clock from the first page (`now`), so relative times ("2 min ago") do not trust the phone's clock. */
export function serverNow(data: InfiniteData<CapturesPage> | undefined): string | undefined {
  return data?.pages[0]?.now;
}
