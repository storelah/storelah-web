"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { CAPTURE_CHANGED } from "./capture-queue";

/** While any row is still processing, look again this often (only while the tab is visible). */
const PROCESSING_REFRESH_MS = 3_000;

/**
 * Keeps a server-rendered list of captures (the Logs page, an app's Recordings view) current while captures are
 * processed in the background: it re-renders the page's server data (router.refresh) on the record button's
 * `capture:changed`, when the tab becomes visible again (entries that finished while the person was away), and every
 * few seconds while `processing` rows are on screen.
 */
export function useLiveCaptures(processing: boolean) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => router.refresh();
    const onVisible = () => document.visibilityState === "visible" && refresh();
    window.addEventListener(CAPTURE_CHANGED, refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(CAPTURE_CHANGED, refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(() => document.visibilityState === "visible" && router.refresh(), PROCESSING_REFRESH_MS);
    return () => clearInterval(timer);
  }, [processing, router]);
}
