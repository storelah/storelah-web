"use client";

import { useSyncExternalStore } from "react";

type Area = "local" | "session";

function area(which: Area): Storage | null {
  try {
    return which === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null; // blocked (private mode, site data off)
  }
}

const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

/**
 * Reads a storage key during render: the value, `null` when the key is not set,
 * or `undefined` when storage cannot be read (on the server, or blocked).
 */
export function useStoredValue(which: Area, key: string): string | null | undefined {
  return useSyncExternalStore(
    subscribe,
    () => {
      const s = area(which);
      if (!s) return undefined;
      try {
        return s.getItem(key);
      } catch {
        return undefined;
      }
    },
    () => undefined,
  );
}

/** Writes (or removes, with null) a key and re-renders every reader. */
export function writeStored(which: Area, key: string, value: string | null) {
  const s = area(which);
  if (!s) return;
  try {
    if (value == null) s.removeItem(key);
    else s.setItem(key, value);
  } catch {}
  listeners.forEach((l) => l());
}
