"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { CAPTURE_CHANGED, isFollowing, releaseStream, takeStream, type CaptureChangedDetail } from "./capture-queue";
import { isFinal } from "./outbox-core";

/** Without an event stream, each processing capture is looked at this often (only while the tab is visible). */
const PROCESSING_CHECK_MS = 3_000;
/** A stream that has said nothing for this long (not even the state it sends on connect) is given up for polling. */
const STREAM_SILENCE_MS = 3_000;

/**
 * Keeps a server-rendered list current while captures are processed in the background (the Logs page, an app's
 * Recordings view, a table's "Filling in…" rows): it re-renders the page's server data (router.refresh) on the record
 * button's `capture:changed` (except a final one, which the record button refreshes for itself), when the tab becomes
 * visible again (entries that finished while the person was away), and when one of the `processing` captures on
 * screen changes in a way the list shows: what was heard arrived, or it reached its outcome. Those are followed over
 * GET /api/captures/:id/events, or checked every few seconds at GET /api/captures/:id when a stream is unavailable;
 * the page is refreshed only on such a change, never on a timer. Captures the record button follows itself are left
 * to it (it announces them), so one capture never has two followers on a page.
 */
export function useLiveCaptures(processing: string[]) {
  const router = useRouter();
  useEffect(() => {
    const refresh = (e?: Event) => !(e as CustomEvent<CaptureChangedDetail> | undefined)?.detail?.final && router.refresh();
    const onVisible = () => document.visibilityState === "visible" && router.refresh();
    window.addEventListener(CAPTURE_CHANGED, refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(CAPTURE_CHANGED, refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);
  useWatchCaptures(processing);
}

/**
 * Refreshes the page's server data when one of these `processing` captures changes in a way a list shows (what was
 * heard arrived, or its outcome), unless this page's record button follows it already. Alone (without useLiveCaptures'
 * listeners): an app's table and its "Filling in…" rows.
 */
export function useWatchCaptures(processing: string[]) {
  const router = useRouter();
  const ids = processing.join(",");
  useEffect(() => {
    if (!ids) return;
    const stops = ids.split(",").map((id) => watchCapture(id, () => router.refresh()));
    return () => stops.forEach((stop) => stop());
  }, [ids, router]);
}

type Seen = { capture: { status: string; transcript: string } };

/**
 * Calls `onChange` when a processing capture's transcript arrives and when it reaches its outcome. Returns the stop.
 * Over an event stream when one of the tab's slots is free (takeStream, shared with the record button), else by
 * polling; nothing at all while the record button follows it (checked again on every look).
 */
function watchCapture(id: string, onChange: () => void): () => void {
  let stopped = false;
  let heard: string | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let silence: ReturnType<typeof setTimeout> | undefined;
  let es: EventSource | undefined;
  const closeStream = () => {
    clearTimeout(silence);
    if (!es) return;
    es.close();
    es = undefined;
    releaseStream();
  };
  const stop = () => {
    stopped = true;
    clearInterval(timer);
    closeStream();
  };
  const finished = () => {
    if (stopped) return;
    stop();
    onChange();
  };
  const seen = (view: Seen) => {
    if (isFinal(view.capture.status)) return finished();
    // The first state only sets what is known; what was heard arriving after it is a change the list shows.
    if (heard !== null && !heard && view.capture.transcript) onChange();
    heard = view.capture.transcript;
  };
  const poll = () => {
    if (stopped || timer) return;
    timer = setInterval(() => {
      if (document.visibilityState !== "visible" || isFollowing(id)) return;
      void fetch(`/api/captures/${id}`, { cache: "no-store" })
        .then(async (res) => {
          // Gone (deleted): the list is out of date as well.
          if (res.status === 404) return finished();
          if (!res.ok) return;
          seen((await res.json()) as Seen);
        })
        .catch(() => {});
    }, PROCESSING_CHECK_MS);
  };
  const fallBack = () => {
    closeStream();
    poll();
  };
  const watch = () => {
    clearTimeout(silence);
    silence = setTimeout(fallBack, STREAM_SILENCE_MS);
  };
  if (!isFollowing(id) && takeStream()) {
    const source = new EventSource(`/api/captures/${id}/events`);
    es = source;
    watch();
    source.onmessage = (e) => {
      clearTimeout(silence);
      // The record button took it on meanwhile: one follower is enough (the poll below stays idle while it follows).
      if (isFollowing(id)) return fallBack();
      try {
        seen(JSON.parse(e.data as string) as Seen);
      } catch {}
    };
    // Closed for good (an error status): check by polling instead. Reconnecting: give it a moment.
    source.onerror = () => (source.readyState === EventSource.CLOSED ? fallBack() : watch());
  } else poll();
  return stop;
}
