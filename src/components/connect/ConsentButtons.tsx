"use client";

import { useState } from "react";
import { primaryButton, secondaryButton } from "./ConnectShell";

/**
 * Allow or Cancel on /connect/consent: POST /api/auth/oauth2/consent with the page's signed query, then go where the
 * answer says (the AI app's redirect with a code, or with access_denied). `allow` false shows Cancel only (a person who
 * may not connect yet can still send the AI app a clean refusal).
 */
export function ConsentButtons({ oauthQuery, allow = true }: { oauthQuery: string; allow?: boolean }) {
  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function answer(accept: boolean) {
    setBusy(accept ? "allow" : "deny");
    setError(null);
    try {
      const res = await fetch("/api/auth/oauth2/consent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accept, oauth_query: oauthQuery }),
      });
      const body = (await res.json().catch(() => null)) as { url?: string; error_description?: string; message?: string } | null;
      if (!res.ok || !body?.url) throw new Error(body?.error_description || body?.message || "That did not work. Start connecting again from your AI app.");
      window.location.assign(body.url);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  return (
    <div className="mt-8 flex w-full flex-col gap-3">
      {allow ? (
        <button type="button" disabled={busy !== null} className={primaryButton} onClick={() => answer(true)}>
          {busy === "allow" ? "Connecting…" : "Allow"}
        </button>
      ) : null}
      <button type="button" disabled={busy !== null} className={secondaryButton} onClick={() => answer(false)}>
        {busy === "deny" ? "Cancelling…" : "Cancel"}
      </button>
      {error ? (
        <p role="alert" className="mt-1 text-[14px] text-ink-2">
          {error}
        </p>
      ) : null}
    </div>
  );
}
