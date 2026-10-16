// A held capture over the wire (01-BACKEND-CONTRACT.md: GET/POST /api/captures/[id]): the sheet reads it with the
// session cookie through apiFetch, and settles it with the same bodies the web picker sends (confirmBody,
// DISCARD_BODY: the shared CaptureActionRequest). A refusal comes back as an ApiFailure carrying the server's words.
import { useQuery, type UseQueryOptions } from "@tanstack/react-query";

import type { RequestOf, ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";
import type { CaptureResponse } from "@storelah/shared/domain/dto";

import { apiFetch, apiPost } from "@/lib/api/client";
import { qk } from "@/lib/api/queries/keys";

export type CaptureAction = RequestOf<"captureAction">;
export type CaptureActionReply = ResponseOf<"captureAction">;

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
