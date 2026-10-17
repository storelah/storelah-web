// Keeps the Logs feed (and an app's Recordings view) current while entries are worked on elsewhere: a capture made on
// the web or another device, or one this phone's queue does not follow, would otherwise keep its "Working on it" tile
// until the screen is refocused or pulled (web src/lib/audio/use-live-captures.ts, useWatchCaptures). Each `processing`
// row is followed over GET /api/captures/:id/events while one of MAX_WATCH_STREAMS slots is free, else read at
// GET /api/captures/:id every few seconds; the list is refetched only when what it shows changes: what was heard
// arrived, or the entry reached its outcome. Captures the queue follows are left to it (the dock announces them), so
// one capture never has two followers. Watching stops on the outcome, on blur and while the app is not active.
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { AppState } from "react-native";

import { isFinal, pollDelay } from "@storelah/shared/capture/outbox-core";
import { STREAM_SILENCE_MS } from "@storelah/shared/capture/queue-core";
import type { CaptureResponse } from "@storelah/shared/domain/dto";

import { followCapture } from "@/features/capture/follow";
import { isFollowing } from "@/features/capture/queue";
import { ApiFailure } from "@/lib/api/client";
import { getCaptureView } from "@/lib/api/queries/captures";
import { qk } from "@/lib/api/queries/keys";
import { invalidateRecords } from "@/lib/api/queries/records";

/** Event streams the list opens at once; the rest are polled. The queue keeps its own slots for the dock's captures. */
export const MAX_WATCH_STREAMS = 2;
/** Without a stream, each processing capture is read this often at first (easing off with pollDelay later). */
export const PROCESSING_CHECK_MS = 3_000;

type Seen = Pick<CaptureResponse, "capture">;

/** "unknown" (the moment the app starts) counts as active; "inactive" and "background" do not. */
const isActive = (state: string | null | undefined) => state !== "background" && state !== "inactive";

/** What a watcher reports: the transcript arrived (`final` false), or the outcome (with the view, unless it is gone). */
type OnChange = (final: boolean, view: Seen | null) => void;

/**
 * Watches every capture in `ids` until each reaches its outcome; returns the stop for all of them. The watchers of one
 * call share the stream slots, so at most MAX_WATCH_STREAMS of them hold an event stream.
 */
function watchCaptures(ids: string[], onChange: OnChange): () => void {
  let streams = 0;
  const stops = ids.map((id) => {
    const take = () => (streams < MAX_WATCH_STREAMS ? (streams++, true) : false);
    const release = () => void (streams = Math.max(0, streams - 1));
    return watchCapture(id, onChange, { take, release });
  });
  return () => stops.forEach((stop) => stop());
}

function watchCapture(id: string, onChange: OnChange, slot: { take: () => boolean; release: () => void }): () => void {
  const started = Date.now();
  let stopped = false;
  let heard: string | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  let closeStream: (() => void) | null = null;

  const dropStream = () => {
    clearTimeout(silenceTimer);
    if (!closeStream) return;
    const close = closeStream;
    closeStream = null;
    close();
    slot.release();
  };
  const stop = () => {
    stopped = true;
    clearTimeout(pollTimer);
    dropStream();
  };
  const finished = (view: Seen | null) => {
    if (stopped) return;
    stop();
    onChange(true, view);
  };
  const seen = (view: Seen) => {
    if (isFinal(view.capture.status)) return finished(view);
    // The first state only sets what is known; what was heard arriving after it is a change the list shows.
    if (heard !== null && !heard && view.capture.transcript) onChange(false, view);
    heard = view.capture.transcript;
  };

  const schedule = () => {
    if (stopped) return;
    const delay = Math.max(PROCESSING_CHECK_MS, pollDelay(Date.now() - started));
    pollTimer = setTimeout(() => void look(), delay);
  };
  const look = async () => {
    // The queue took it on meanwhile: it reports the outcome, so this one only checks again later.
    if (!isFollowing(id)) {
      try {
        const view = await getCaptureView(id);
        if (stopped) return;
        seen(view);
      } catch (err) {
        // Gone (deleted): the list is out of date as well. Anything else is asked again on the next look.
        if (err instanceof ApiFailure && err.status === 404) return finished(null);
      }
    }
    schedule();
  };
  const fallBack = () => {
    dropStream();
    if (!stopped && pollTimer === undefined) schedule();
  };
  // A stream that says nothing (not even the state the server sends on connect) is given up for polling.
  const watchSilence = () => {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(fallBack, STREAM_SILENCE_MS);
  };

  if (!isFollowing(id) && slot.take()) {
    const close = followCapture.open(id, {
      message: (data) => {
        if (stopped || !closeStream) return;
        // The queue took it on meanwhile: one follower is enough (the poll stays idle while it follows).
        if (isFollowing(id)) return fallBack();
        clearTimeout(silenceTimer);
        try {
          seen(JSON.parse(data) as Seen);
        } catch {
          // A malformed event changes nothing; the next one (or the poll) says where it is.
        }
      },
      // follow.ts does not reconnect: a dropped or ended stream goes over to polling.
      error: () => fallBack(),
    });
    if (close) {
      closeStream = close;
      watchSilence();
    } else slot.release();
  }
  if (!closeStream && !stopped) schedule();
  return stop;
}

function refreshLists(client: QueryClient, final: boolean, view: Seen | null) {
  void client.invalidateQueries({ queryKey: qk.captureLogs });
  if (final) void invalidateRecords(client, view?.capture.collectionId ?? undefined);
}

/**
 * Refetches the capture lists when one of these `processing` captures changes in a way a list shows (what was heard
 * arrived, or its outcome), and the records it went into on its outcome. Only while the screen is focused and the app
 * is active; captures this phone's queue follows are left to it.
 */
export function useWatchCaptures(ids: string[]) {
  const client = useQueryClient();
  const key = ids.join(",");
  useFocusEffect(
    useCallback(() => {
      if (!key) return;
      let stop: (() => void) | null = null;
      const start = () => {
        if (stop || !isActive(AppState.currentState)) return;
        stop = watchCaptures(key.split(","), (final, view) => refreshLists(client, final, view));
      };
      const pause = () => {
        stop?.();
        stop = null;
      };
      start();
      const sub = AppState.addEventListener("change", (state) => (isActive(state) ? start() : pause()));
      return () => {
        sub.remove();
        pause();
      };
    }, [key, client]),
  );
}
