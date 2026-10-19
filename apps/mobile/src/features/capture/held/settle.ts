// What follows a held capture settled in a sheet (the held sheet, or an entry's in Notifications): its cached copy takes the
// outcome, Notifications and the app's data refetch, the dock card on it turns filed (or says how it ended) once it is read
// again, and a discard closes the sheet. A reply that is still held changes nothing.
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import type { CaptureQueue } from "@storelah/shared/capture/queue-core";
import type { CaptureResponse } from "@storelah/shared/domain/dto";

import { qk } from "@/lib/api/queries/keys";
import { invalidateRecords } from "@/lib/api/queries/records";

import { capturedAt } from "@storelah/shared/location";

import { locateCapture } from "../location";

/**
 * The settle itself, outside React, so a save that goes on after its sheet has closed (held/save.ts) ends the same way.
 * `cardKey`: the dock card the sheet was opened from; without one, every card on this capture is read again.
 */
export function settleCapture(
  queryClient: QueryClient,
  captureId: string,
  r: CaptureResponse,
  { queue, cardKey }: { queue: CaptureQueue | null; cardKey?: string },
) {
  if (r.capture.status === "needs_confirmation") return;
  queryClient.setQueryData(qk.capture(captureId), r);
  void queryClient.invalidateQueries({ queryKey: qk.captureLogs });
  void invalidateRecords(queryClient, r.capture.collectionId ?? undefined);
  const cards = cardKey
    ? [cardKey]
    : (queue?.snapshot() ?? []).filter((c) => c.captureId === captureId).map((c) => c.key);
  for (const key of cards) void queue?.recheck(key);
  // Saved from any surface (the held sheet, Notifications, after the card was dismissed or the app restarted): its records
  // get the phone's place now, under the same rules as a capture saved straight away (asked once, a table with a place,
  // within LOCATE_WINDOW_MS of when it was made). A dock card read again above asks too; the second ask is a no-op.
  if (r.capture.status === "saved" || r.capture.status === "confirmed") {
    const locate = deps.locate ?? locateCapture;
    // When it was recorded (recordedAt), not uploaded: a held entry sent from the outbox later is never located here.
    void locate(captureId, r, capturedAt(r.capture))
      .then((located) => {
        if (!located) return;
        void queryClient.invalidateQueries({ queryKey: qk.capture(captureId) });
        void invalidateRecords(queryClient, r.capture.collectionId ?? undefined);
      })
      .catch(() => {});
  }
}

/** Replaceable pieces of the settle, for tests. */
export const deps: { locate?: typeof locateCapture } = {};

export function useSettleCapture(
  captureId: string,
  { queue, cardKey, onClose }: { queue: CaptureQueue | null; cardKey?: string; onClose: () => void },
) {
  const queryClient = useQueryClient();
  return useCallback(
    (r: CaptureResponse) => {
      settleCapture(queryClient, captureId, r, { queue, cardKey });
      if (r.capture.status === "discarded") onClose();
    },
    [queryClient, captureId, queue, cardKey, onClose],
  );
}
