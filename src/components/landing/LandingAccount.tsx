"use client";

/**
 * The landing header's "Log out", beside "Open app" (OpenAppButton picks one), for someone signed in who has not entered
 * the pre-release code. Every app page sends them here, so this is where they can leave, or switch Google accounts.
 * There is no "Log in": the way in is the code box that holding the wordmark opens (HoldUnlock).
 */
import { useSignOut } from "@/components/auth/SignOutButton";

const pill =
  "flex h-9 items-center rounded-full border border-[#e6e6e9] bg-white px-4 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink transition-colors hover:bg-[#f6f6f7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60";

export function LandingLogOut() {
  const { busy, signOut } = useSignOut();
  return (
    <button type="button" onClick={signOut} disabled={busy} className={pill}>
      {busy ? "Logging out…" : "Log out"}
    </button>
  );
}
