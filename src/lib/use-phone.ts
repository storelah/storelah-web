"use client";

import { useSyncExternalStore } from "react";

/** Below Tailwind's `sm` breakpoint: where a panel becomes a bottom sheet (the Notifications entry, the Build page's template preview). */
const PHONE = "(max-width: 639px)";

function subscribePhone(onChange: () => void) {
  const q = window.matchMedia(PHONE);
  q.addEventListener("change", onChange);
  return () => q.removeEventListener("change", onChange);
}

/** True on a phone-width screen, kept up to date as it changes; false on the server. */
export const usePhone = () => useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE).matches, () => false);
