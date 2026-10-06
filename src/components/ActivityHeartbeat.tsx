"use client";

import { useEffect } from "react";

/** How often time is counted locally, how often it is sent, and how long after the last input a user still counts as active. */
const TICK_MS = 15_000;
const SEND_EVERY_TICKS = 4;
const IDLE_AFTER_MS = 120_000;

function send(seconds: number, beacon: boolean) {
  const body = JSON.stringify({ seconds: Math.round(seconds) });
  try {
    if (beacon && navigator.sendBeacon?.("/api/activity", new Blob([body], { type: "application/json" }))) return;
    void fetch("/api/activity", { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" } }).catch(() => {});
  } catch {
    // Activity is a statistic: a lost heartbeat is fine.
  }
}

/**
 * Counts active app time for the admin's cost report (POST /api/activity → user_activity_daily). Every TICK_MS the
 * tab adds TICK_MS to a local tally when it is visible and the user moved, tapped or typed in the last IDLE_AFTER_MS;
 * the tally is sent once a minute, and on leaving (tab hidden or page closed) with sendBeacon, so nothing is lost and
 * an idle or background tab sends nothing at all. Input listeners only store a timestamp (passive), so they cost
 * nothing on the hot path.
 */
export function useActivityHeartbeat(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let lastInput = Date.now();
    let pendingMs = 0;
    let ticks = 0;
    const touch = () => {
      lastInput = Date.now();
    };
    const flush = (beacon: boolean) => {
      if (pendingMs < 1_000) return;
      send(pendingMs / 1000, beacon);
      pendingMs = 0;
    };
    const tick = () => {
      if (document.visibilityState === "visible" && Date.now() - lastInput < IDLE_AFTER_MS) pendingMs += TICK_MS;
      if (++ticks % SEND_EVERY_TICKS === 0) flush(false);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush(true);
      else touch();
    };
    const onPageHide = () => flush(true);
    const opts = { passive: true } as const;
    window.addEventListener("pointerdown", touch, opts);
    window.addEventListener("pointermove", touch, opts);
    window.addEventListener("keydown", touch, opts);
    window.addEventListener("wheel", touch, opts);
    window.addEventListener("touchstart", touch, opts);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    const timer = window.setInterval(tick, TICK_MS);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", touch);
      window.removeEventListener("pointermove", touch);
      window.removeEventListener("keydown", touch);
      window.removeEventListener("wheel", touch);
      window.removeEventListener("touchstart", touch);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      flush(true);
    };
  }, [enabled]);
}

/** Mounted once in the (app) layout, for members only and never while an admin simulates an account. */
export function ActivityHeartbeat({ enabled }: { enabled: boolean }) {
  useActivityHeartbeat(enabled);
  return null;
}
