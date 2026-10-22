"use client";

import { useState } from "react";
import { connectAuthClient } from "@/lib/connect-auth-client";
import { primaryButton } from "./ConnectShell";

/**
 * "Continue with Google" on /connect. The client adds the signed OAuth query to the sign-in request, Better Auth keeps
 * it in the sign-in's server-side state across Google's redirect, and when the callback sets the session it runs the
 * authorization again: on to /connect/consent, or straight back to the AI app when it was allowed before.
 * `callbackURL` is only where Google sends someone if that resumption had nothing to resume.
 */
export function ConnectSignIn({ retryHref }: { retryHref: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-8 w-full">
      <button
        type="button"
        disabled={busy}
        className={primaryButton}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const { error } = await connectAuthClient.signIn.social({ provider: "google", callbackURL: "/", errorCallbackURL: retryHref });
            if (error) throw new Error(error.message || "Google sign-in could not start. Try again.");
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}
      >
        {busy ? "Opening Google…" : "Continue with Google"}
      </button>
      {error ? (
        <p role="alert" className="mt-3 text-[14px] text-ink-2">
          {error}
        </p>
      ) : null}
    </div>
  );
}
