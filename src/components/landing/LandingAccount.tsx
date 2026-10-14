"use client";

/**
 * The landing header's account buttons, beside "Open app" (OpenAppButton picks one):
 *  - "Log out", for someone signed in who has not entered the pre-release code. Every app page sends them here, so this
 *    is where they can leave, or switch Google accounts.
 *  - "Log in", for a visitor while the pre-release gate is off (PRERELEASE_GATE=off: signing in is enough). Google
 *    sign-in comes back to the app page that sent them here (`?next=`), else Build.
 */
import { useState } from "react";
import { useSignOut } from "@/components/auth/SignOutButton";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "@/lib/next-path";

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

export function LandingLogIn() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const to = safeNext(new URLSearchParams(window.location.search).get("next")) ?? "/build";
        await authClient.signIn.social({ provider: "google", callbackURL: to });
      }}
      className={pill}
    >
      {busy ? "Opening Google…" : "Log in"}
    </button>
  );
}
