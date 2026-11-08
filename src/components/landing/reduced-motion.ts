/**
 * The visitor's reduced-motion setting, followed live, for the landing's pieces that change with it
 * (docs/design/ui-libraries.md): `reducedMotion()` reads it now, `useReducedMotionLive(server)` re-renders when it
 * changes (`server` is what the server render assumes), and `onReducedMotionChange` calls back on each change.
 * motion's own `useReducedMotion` reads it once, so it can't stand in here.
 */
import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

export const reducedMotion = () => window.matchMedia(QUERY).matches;

export function onReducedMotionChange(onChange: () => void) {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export const useReducedMotionLive = (server: boolean) => useSyncExternalStore(onReducedMotionChange, reducedMotion, () => server);
