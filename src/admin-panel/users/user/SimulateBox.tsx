"use client";

/**
 * The "Simulate account" action: asks why (the reason goes in the audit trail), then starts a 30-minute read-only
 * view as this user and opens the app at "/build" in this tab, where the amber banner marks it and offers Exit.
 */
import { useState } from "react";
import { Button } from "@/components/ui";

export function SimulateBox({ userId, name, disabledReason }: { userId: string; name: string; disabledReason?: string }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/admin/simulate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId, reason }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { redirect?: string; error?: string } | null;
    if (!res?.ok) {
      setBusy(false);
      setError(body?.error ?? "Could not start the simulation.");
      return;
    }
    // A full load, not a client navigation: every server component must render again as the simulated user.
    window.location.assign(body?.redirect ?? "/build");
  }

  return (
    <div className="surface space-y-4 p-6 ring-2 ring-warn/40">
      <div>
        <h2 className="text-base tracking-tight text-ink">Simulate account</h2>
        <p className="mt-1 text-sm text-ink-2">
          See the app exactly as {name} sees it, read-only, for 30 minutes. Nothing can be created, changed or deleted, and the start and end are logged.
        </p>
      </div>
      {disabledReason ? (
        <p className="text-sm text-ink-3">{disabledReason}</p>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          <label className="block space-y-1.5">
            <span className="text-xs text-ink-3">Why are you opening this account?</span>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              maxLength={500}
              required
              minLength={3}
              placeholder="e.g. They reported their spending chart is empty"
              className="w-full resize-none rounded-[var(--radius-md)] bg-surface px-4 py-3 text-sm text-ink outline-none placeholder:text-ink-3 focus:ring-4 focus:ring-surface-2"
            />
          </label>
          {error && <p className="text-sm text-bad">{error}</p>}
          <Button type="submit" className="w-full bg-warn text-bg hover:bg-warn hover:opacity-90" disabled={busy || reason.trim().length < 3}>
            {busy ? "Opening…" : `View as ${name}`}
          </Button>
        </form>
      )}
    </div>
  );
}
