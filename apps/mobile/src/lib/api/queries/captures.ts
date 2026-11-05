import { useInfiniteQuery, useQuery, type InfiniteData, type UseQueryOptions } from "@tanstack/react-query";

import type { RequestOf, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";
import type { CaptureResponse } from "@storelah/shared/domain/dto";

import { apiFetch, apiPost } from "../client";
import { qk } from "./keys";

export type CapturesPage = ResponseOf<"captures">;
export type CaptureAction = RequestOf<"captureAction">;
export type CaptureActionReply = ResponseOf<"captureAction">;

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

export type NotificationsPage = ResponseOf<"notifications">;
export type FeedRow = NotificationsPage["rows"][number];
export type NoticeFeedRow = Extract<FeedRow, { type: "notice" }>;

/** A money engine's line, not a capture. An app's Recordings read the capture log, whose rows say neither. */
export const isNotice = (row: { type?: string }): row is NoticeFeedRow => row.type === "notice";

/**
 * What Notifications lists: GET /api/notifications, captures and the money engine's lines in one list, newest first. With
 * `app`, that app's Recordings: its captures alone. One cursor page at a time.
 */
export function useFeed(o: { app?: string | null } = {}) {
  const app = o.app ?? null;
  return useInfiniteQuery({
    queryKey: app ? qk.captures({ app }) : qk.notifications,
    queryFn: ({ pageParam }) =>
      apiFetch<NotificationsPage>(
        app ? routes.captures({ cursor: pageParam, app }) : routes.notifications({ cursor: pageParam }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (p: NotificationsPage) => p.nextCursor,
  });
}

/** The server's clock from the first page (`now`), so relative times ("2 min ago") do not trust the phone's clock. */
export function serverNow(data: InfiniteData<{ now?: string }> | undefined): string | undefined {
  return data?.pages[0]?.now;
}

/**
 * How many of the person's captures are Unsaved, waiting on them (needs_confirmation, for any reason): the server's
 * count on the whole log's first page (`unsaved`), else, from a server that does not send it yet, the held rows of the
 * pages loaded so far. Zero while nothing is loaded.
 */
export function unsavedOf(data: InfiniteData<CapturesPage | NotificationsPage> | undefined): number {
  const counted = data?.pages[0]?.unsaved;
  if (typeof counted === "number") return counted;
  return (
    data?.pages.reduce(
      (n, p) => n + (p.rows as FeedRow[]).filter((r) => !isNotice(r) && r.status === "needs_confirmation").length,
      0,
    ) ?? 0
  );
}

/**
 * The red dot on the bar's Notifications tab: the Unsaved count, read from the same query as the Notifications feed
 * (all apps' log), so every refetch the feed, the dock and the held sheets already cause (a capture reaching its
 * outcome, a held one saved or discarded) moves it too. Count-based: it clears only when none is left.
 */
export function useUnsavedCount(): number {
  return unsavedOf(useFeed().data);
}

// One capture over the wire (01-BACKEND-CONTRACT.md: GET/POST /api/captures/[id]): the held sheet and the Notifications
// detail read it with the session cookie through apiFetch, and the held sheet settles it with the same bodies the web
// picker sends (confirmBody, DISCARD_BODY: the shared CaptureActionRequest). A refusal comes back as an ApiFailure
// carrying the server's words.

/** GET /api/captures/:id, never from a cache in between (the server sends no-store). */
export function getCaptureView(id: string): Promise<CaptureResponse> {
  return apiFetch<CaptureResponse>(routes.capture1(id), { headers: { "cache-control": "no-cache" } });
}

/** POST /api/captures/:id: confirm into a table (with the rows as edited) or discard. */
export function postCaptureAction(id: string, body: CaptureAction): Promise<CaptureActionReply> {
  return apiPost<CaptureActionReply>(routes.capture1(id), body);
}

type CaptureViewOptions = Pick<
  UseQueryOptions<CaptureResponse, Error, CaptureResponse, ReturnType<typeof qk.capture>>,
  "refetchInterval"
>;

/**
 * One capture, read fresh on open. `initial` (the dock card's copy, when the sheet was opened from it) shows at once
 * while the fresh copy loads, so the picker is never a spinner first. `refetchInterval` reads it again on a timer
 * (the entry detail, while the capture is still being worked on).
 */
export function useCaptureView(id: string, initial?: CaptureResponse, opts: CaptureViewOptions = {}) {
  return useQuery({
    queryKey: qk.capture(id),
    queryFn: () => getCaptureView(id),
    initialData: initial,
    initialDataUpdatedAt: 0,
    enabled: id !== "",
    refetchInterval: opts.refetchInterval,
  });
}
