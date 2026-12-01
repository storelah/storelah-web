// The dock's voice half on this phone: the platform capture recorder (recorder.ts on iOS, recorder.android.ts on
// Android) behind the dock's `DockRecorder` contract. `finish(true)` stops the microphone and files the WAV into the
// capture queue by its path (the outbox moves the file into its own folder, queue.ts); `finish(false)` stops it and
// deletes the file. A recording that never really started (the app left while it was opening, the permission was
// refused) has nothing to file and ends quietly: the dock already said why.
import { useMemo } from "react";

import type { CaptureQueue } from "@storelah/shared/capture/queue-core";

import type { DockRecorder } from "./Dock";
import { useCaptureRecorder } from "./recorder";
import type { CaptureRecorder } from "./recorder-config";

/** The adapter over one capture recorder. Exported for tests; the dock uses `useDockRecorder`. */
export function dockRecorder(rec: CaptureRecorder, queue: CaptureQueue | null): DockRecorder {
  return {
    start: () => rec.start(),
    async finish(send, appId, recordId) {
      // Signed out mid-recording: there is no one to file it for.
      if (!send || !queue) return rec.cancel();
      const clip = await rec.stop();
      if (!clip) return;
      await queue.submit({
        kind: "voice",
        file: { uri: clip.uri, type: clip.mime },
        ...(appId ? { appId } : {}),
        ...(recordId ? { recordId } : {}),
      });
    },
    onLevel: (cb) => rec.onLevel(cb),
  };
}

/**
 * The dock's recorder, or null where this phone cannot record a WAV the server takes (the dock then offers typing).
 * `onInterrupted`: a call, Siri or leaving the app cut the recording off; the dock decides to send or discard.
 */
export function useDockRecorder(queue: CaptureQueue | null, onInterrupted: () => void): DockRecorder | null {
  const rec = useCaptureRecorder({ onInterrupted });
  // A new adapter when the signed-in user (their queue) changes; the microphone underneath stays the same.
  return useMemo(() => (rec ? dockRecorder(rec, queue) : null), [rec, queue]);
}
