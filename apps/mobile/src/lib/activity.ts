// Active app time for the admin's cost report (POST /api/activity), ported from the web's ActivityHeartbeat.tsx.
// Every TICK_MS the app adds TICK_MS to a local tally while it is in the foreground; the tally is sent every
// SEND_EVERY_TICKS ticks and when the app leaves the foreground, so a backgrounded app sends nothing.
import { useEffect } from "react";
import { AppState } from "react-native";

import { routes } from "@storelah/shared/api/routes";

import { apiPost } from "./api/client";

export const TICK_MS = 15_000;
export const SEND_EVERY_TICKS = 4;

export function useActivityHeartbeat(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let pendingMs = 0;
    let ticks = 0;
    const flush = () => {
      if (pendingMs < 1_000) return;
      const seconds = Math.round(pendingMs / 1000);
      pendingMs = 0;
      // Activity is a statistic: a lost heartbeat is fine.
      apiPost(routes.activity(), { seconds }).catch(() => {});
    };
    const timer = setInterval(() => {
      if (AppState.currentState === "active") pendingMs += TICK_MS;
      if (++ticks % SEND_EVERY_TICKS === 0) flush();
    }, TICK_MS);
    const sub = AppState.addEventListener("change", (next) => {
      if (next !== "active") flush();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
      flush();
    };
  }, [enabled]);
}
