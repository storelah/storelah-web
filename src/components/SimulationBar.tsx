"use client";

/**
 * The visible part of SimulationBanner. Fixed to the top with a spacer under it, and an amber frame around the
 * whole window, so the read-only simulated view stays unmistakable while scrolling. Exit ends the simulation on the
 * server (DELETE /api/admin/simulate) and returns to the admin area; when the time runs out it exits by itself.
 */
import { useEffect, useState } from "react";

type Props =
  | { mode: "active"; name: string; email: string; adminName: string; expiresAt: string; minutesLeft: number }
  | { mode: "stale" };

async function exit(to: string) {
  await fetch("/api/admin/simulate", { method: "DELETE" }).catch(() => null);
  // A full load, so every server component renders again as the admin.
  window.location.assign(to);
}

export function SimulationBar(props: Props) {
  const [busy, setBusy] = useState(false);
  const [minutes, setMinutes] = useState(props.mode === "active" ? props.minutesLeft : 0);
  const expiresAt = props.mode === "active" ? props.expiresAt : null;

  useEffect(() => {
    if (!expiresAt) return;
    const tick = () => {
      const left = Date.parse(expiresAt) - Date.now();
      if (left <= 0) void exit("/admin");
      else setMinutes(Math.ceil(left / 60_000));
    };
    const id = window.setInterval(tick, 15_000);
    return () => window.clearInterval(id);
  }, [expiresAt]);

  const button = (label: string, to: string) => (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void exit(to);
      }}
      className="h-7 shrink-0 rounded-[var(--radius-pill)] bg-ink px-3.5 text-xs font-medium text-bg transition hover:opacity-90 disabled:opacity-50"
    >
      {busy ? "Exiting…" : label}
    </button>
  );

  if (props.mode === "stale") {
    return (
      <div role="status" className="flex items-center justify-center gap-3 bg-warn/15 px-4 py-2 text-xs text-ink">
        <span>A simulated view ended on this browser; changes stay blocked until it is cleared.</span>
        {button("Clear", "/build")}
      </div>
    );
  }

  return (
    <>
      {/* The page's own sticky header sits under the bar instead of behind it. */}
      <style>{`body > header.sticky { top: 2.75rem; }`}</style>
      <div aria-hidden className="pointer-events-none fixed inset-0 z-[70] border-4 border-warn" />
      <div role="alert" className="fixed inset-x-0 top-0 z-[71] flex h-11 items-center gap-3 bg-warn px-4 text-sm text-ink sm:px-6">
        <span className="shrink-0 rounded-[var(--radius-pill)] bg-ink/10 px-2 py-0.5 text-xs font-medium">Read-only</span>
        <p className="min-w-0 flex-1 truncate" title={`Opened by ${props.adminName}`}>
          <span className="max-sm:hidden">Viewing as </span>
          <strong className="font-medium">{props.name}</strong> <span className="max-sm:hidden">({props.email})</span>
          <span className="text-ink/70">
            <span className="max-sm:hidden"> · read-only</span> · {minutes} min left
          </span>
        </p>
        {button("Exit", "/admin")}
      </div>
      <div aria-hidden className="h-11 shrink-0" />
    </>
  );
}
