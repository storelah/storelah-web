// A held entry saved from the "Which app?" drawer (HeldConfirm): the drawer closes at once and the save goes on here,
// outside any screen, through the same confirm request (POST /api/captures/:id, confirmBody). While it runs, and for a
// moment after, the entry's rows read from `useHeldSaves`: its dock card and its Notifications row say "Saving…", then
// "Saved to Money"; a save that got no answer says "Couldn't save" with "Try again" (saves.ts). Saved or discarded elsewhere
// meanwhile, it simply ends the way it ended there. The settle is the sheets' own (settleCapture).
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import { confirmBody, type PickPlace } from "@storelah/shared/capture/held-places";
import type { CaptureQueue } from "@storelah/shared/capture/queue-core";
import type { CaptureResponse } from "@storelah/shared/domain/dto";

import { getCaptureView, postCaptureAction, type CaptureActionReply } from "@/lib/api/queries/captures";
import { haptic } from "@/ui/haptics";

import { SAVED_STAY_MS, putHeldSave, useHeldSaves } from "./saves";
import { settleCapture } from "./settle";

/** The capture once saved into `place`: the table's fields and entries from the server's reply when it gave them. */
export function savedResult(result: CaptureResponse, place: PickPlace, reply: CaptureActionReply): CaptureResponse {
  const { capture } = result;
  // Narrowed, not cast: only the saved reply carries the table's fields and entries.
  const saved = "fields" in reply ? reply : null;
  const known = result.collection?.id === place.collectionId ? result.collection.fields : [];
  return {
    ...result,
    collection: {
      id: place.collectionId,
      key: "",
      label: place.label,
      appSlug: place.appSlug,
      appName: place.appName,
      appIcon: place.appIcon,
      appIconColor: place.appIconColor,
      // The wire field leaves out its owners; they are this capture's tenant and the table just saved into.
      fields:
        saved?.fields.map((f) => ({ ...f, tenantId: capture.tenantId, collectionId: place.collectionId })) ??
        (known.length ? known : (result.suggestionFields?.[place.collectionId] ?? [])),
    },
    capture: {
      ...capture,
      status: "confirmed",
      collectionId: place.collectionId,
      entries: saved?.entries ?? place.rows ?? [],
    },
  };
}

/** Saves a held capture into `place` in the background; one save per capture at a time. */
export function saveHeld({
  queryClient,
  queue,
  cardKey,
  result,
  place,
}: {
  queryClient: QueryClient;
  queue: CaptureQueue | null;
  cardKey?: string;
  result: CaptureResponse;
  place: PickPlace;
}) {
  const captureId = result.capture.id;
  if (useHeldSaves.getState().saves[captureId]?.state === "saving") return;
  const retry = () => saveHeld({ queryClient, queue, cardKey, result, place });
  const settle = (r: CaptureResponse) => settleCapture(queryClient, captureId, r, { queue, cardKey });
  putHeldSave(captureId, { state: "saving", appName: place.appName || place.label, retry });
  void (async () => {
    try {
      const reply = await postCaptureAction(captureId, confirmBody(place.collectionId));
      haptic.success();
      settle(savedResult(result, place, reply));
      putHeldSave(captureId, { state: "saved", appName: place.appName || place.label, retry });
      setTimeout(() => {
        if (useHeldSaves.getState().saves[captureId]?.state === "saved") putHeldSave(captureId, null);
      }, SAVED_STAY_MS);
    } catch {
      // Saved or discarded elsewhere meanwhile: it ends as it ended there.
      const now = await getCaptureView(captureId).catch(() => null);
      if (now && now.capture.status !== "needs_confirmation") {
        settle(now);
        putHeldSave(captureId, null);
        return;
      }
      haptic.error();
      putHeldSave(captureId, { state: "failed", appName: place.appName || place.label, retry });
    }
  })();
}

/** A drawer's choice: close it, then save there in the background. */
export function usePickHeld({
  queue,
  cardKey,
  onClose,
}: {
  queue: CaptureQueue | null;
  cardKey?: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  return useCallback(
    (result: CaptureResponse, place: PickPlace) => {
      onClose();
      saveHeld({ queryClient, queue, cardKey, result, place });
    },
    [queryClient, queue, cardKey, onClose],
  );
}
