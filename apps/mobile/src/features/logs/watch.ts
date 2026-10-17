// Keeps the Notifications feed (and an app's Recordings view) current while entries are worked on elsewhere: a capture made on
// the web or another device, or one this phone's queue does not follow, would otherwise keep its row's "Saving…" status
// until the screen is refocused or pulled (web src/lib/audio/use-live-captures.ts, useWatchCaptures). Each `processing`
// row is followed over GET /api/captures/:id/events while one of the queue's stream slots is free (openCaptureStream,
// shared with the dock, as on the web), else read at GET /api/captures/:id every few seconds; the list is refetched
// only when what it shows changes: what was heard arrived, or the entry reached its outcome. Captures the queue follows
// are left to it (the dock announces them), so one capture never has two followers. Watching stops on the outcome, on
// blur and while the app is in the background.
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { AppState } from "react-native";

import { isFinal, pollDelay } from "@storelah/shared/capture/outbox-core";
import type { CaptureResponse } from "@storelah/shared/domain/dto";

import { isFollowing, openCaptureStream } from "@/features/capture/queue";
import { ApiFailure } from "@/lib/api/client";
import { getCaptureView } from "@/lib/api/queries/captures";
import { qk } from "@/lib/api/queries/keys";
import { invalidateRecords } from "@/lib/api/queries/records";

/** Without a stream, each processing capture is read this often at first (easing off with pollDelay later). */
export const PROCESSING_CHECK_MS = 3_000;

type Seen = Pick<CaptureResponse, "capture">;

/** What a watcher reports: the transcript arrived (`final` false), or the outcome (with the view, unless it is gone). */
type OnChange = (final: boolean, view: Seen | null) => void;

/** Watches every capture in `ids` until each reaches its outcome; returns the stop for all of them. */
function watchCaptures(ids: string[], onChange: OnChange): () => void {
  const stops = ids.map((id) => watchCapture(id, onChange));
  return () => stops.forEach((stop) => stop());
}

function watchCapture(id: string, onChange: OnChange): () => void {
  const started = Date.now();
  let stopped = false;
  let heard: string | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let closeStream: (() => void) | null = null;

  const dropStream = () => {
    closeStream?.();
    closeStream = null;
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

  if (!isFollowing(id)) {
    closeStream = openCaptureStream(id, {
      message: (data) => {
        if (stopped) return;
        // The queue took it on meanwhile: one follower is enough (the poll stays idle while it follows).
        if (isFollowing(id)) return fallBack();
        try {
          seen(JSON.parse(data) as Seen);
        } catch {
          // A malformed event changes nothing; the next one (or the poll) says where it is.
        }
      },
      // Failed for good or silent for STREAM_SILENCE_MS (the queue closed it and gave its slot back): poll instead.
      giveUp: fallBack,
    });
  }
  if (!closeStream) schedule();
  return stop;
}

function refreshLists(client: QueryClient, final: boolean, view: Seen | null) {
  void client.invalidateQueries({ queryKey: qk.captureLogs });
  if (final) void invalidateRecords(client, view?.capture.collectionId ?? undefined);
}

/**
 * Refetches the capture lists when one of these `processing` captures changes in a way a list shows (what was heard
 * arrived, or its outcome), and the records it went into on its outcome. Only while the screen is focused and the app
 * is not in the background; captures this phone's queue follows are left to it.
 */
export function useWatchCaptures(ids: string[]) {
  const client = useQueryClient();
  const key = ids.join(",");
  useFocusEffect(
    useCallback(() => {
      if (!key) return;
      let stop: (() => void) | null = null;
      const start = () => {
        if (stop || AppState.currentState === "background") return;
        stop = watchCaptures(key.split(","), (final, view) => refreshLists(client, final, view));
      };
      const pause = () => {
        stop?.();
        stop = null;
      };
      start();
      // Only a real departure counts, the rule LogsFeed and listenForFocus use: iOS goes "inactive" without leaving the
      // foreground (Control Center, a call banner, Face ID, a half swipe into the switcher), so that keeps every stream
      // and poll. Leaving the app always passes through "background"; "active" after it starts them again.
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "background") pause();
        else if (state === "active") start();
      });
      return () => {
        sub.remove();
        pause();
      };
    }, [key, client]),
  );
}
