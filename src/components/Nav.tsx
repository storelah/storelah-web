"use client";

import { authClient, currentPage } from "@/lib/auth-client";

const signIn = () => authClient.signIn.social({ provider: "google", callbackURL: currentPage() });

/** Log in, for a visitor: a small pill on the right of the header. */
export function LogInButton() {
  return (
    <button type="button" onClick={signIn} className="h-9 rounded-[var(--radius-pill)] bg-ink px-4 text-sm font-medium text-bg outline-none transition active:scale-95 focus-visible:ring-4 focus-visible:ring-surface-2">
      Log in
    </button>
  );
}
