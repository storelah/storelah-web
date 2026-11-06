"use client";

/**
 * The waitlist, as one compact pill: an email field and a "Join waitlist" button (all caps) (an arrow on very narrow screens). Posts to /api/waitlist and answers in
 * place. One status line is always mounted (aria-live) and only its text changes, so screen readers hear the error or
 * the confirmation. An address that was already on the list is told so. The button is locked while a request is in
 * flight, so a double tap sends once. `tone="dark"` for dark sections.
 */
import { useId, useState } from "react";
import { cx } from "@/components/ui";

type State = { kind: "idle" } | { kind: "loading" } | { kind: "joined"; again: boolean } | { kind: "error"; message: string };

const MESSAGES: Record<string, string> = {
  invalid_email: "That email doesn't look right.",
  rate_limited: "Too many tries. Wait a minute.",
};
const GENERIC = "Something went wrong. Try again.";
const JOINED = "You're on the list. We'll email you at launch.";
const ALREADY_JOINED = "You're already on the list. We'll email you at launch.";

export function WaitlistForm({
  source,
  note,
  tone = "light",
  className,
}: {
  source: "landing-hero" | "landing-footer" | "claude-page";
  /** The one line under the pill until there is an answer. */
  note: string;
  tone?: "light" | "dark";
  className?: string;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const id = useId();
  const inputId = `${id}-email`;
  const statusId = `${id}-status`;
  const busy = state.kind === "loading";
  const joined = state.kind === "joined";
  const error = state.kind === "error" ? state.message : null;
  const dark = tone === "dark";

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    if (!email) {
      setState({ kind: "error", message: "Enter your email to join." });
      return;
    }
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, source }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; alreadyJoined?: boolean; error?: string } | null;
      if (res.ok && body?.ok) setState({ kind: "joined", again: body.alreadyJoined === true });
      else setState({ kind: "error", message: (body?.error && MESSAGES[body.error]) || GENERIC });
    } catch {
      setState({ kind: "error", message: GENERIC });
    }
  }

  return (
    <div className={cx("w-full max-w-[25rem]", className)}>
      {!joined && (
        <form onSubmit={submit} noValidate aria-busy={busy}>
          <div
            className={cx(
              "flex h-13 items-center gap-2 rounded-full border p-1 pl-5 transition-[border-color,box-shadow] focus-within:ring-4",
              dark
                ? "border-white/15 bg-white/[0.07] focus-within:border-white/40 focus-within:ring-white/10"
                : "border-grey-2 bg-white focus-within:border-ink focus-within:ring-brand/15",
              error && (dark ? "border-[#ff8a8a]" : "border-[#b91c1c]"),
            )}
          >
            <label htmlFor={inputId} className="sr-only">
              Email address
            </label>
            <input
              id={inputId}
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              placeholder="Your email"
              aria-invalid={!!error}
              aria-describedby={statusId}
              readOnly={busy}
              onChange={() => error && setState({ kind: "idle" })}
              className={cx(
                "h-full min-w-0 flex-1 bg-transparent text-[15px] font-medium tracking-[-0.01em] outline-none read-only:opacity-60",
                dark ? "text-white placeholder:text-white/45" : "text-ink placeholder:text-ink-3",
              )}
            />
            <button
              type="submit"
              disabled={busy}
              aria-label={busy ? "Joining the waitlist" : "Join waitlist"}
              className={cx(
                "flex h-11 shrink-0 items-center justify-center gap-2 rounded-full px-5 text-[13px] font-semibold uppercase tracking-[0.06em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-wait max-[359px]:w-11 max-[359px]:px-0",
                dark
                  ? "bg-brand text-white hover:bg-brand-hover focus-visible:outline-white"
                  : "bg-brand text-white hover:bg-brand-hover focus-visible:outline-brand",
              )}
            >
              {busy ? (
                <Spinner />
              ) : (
                <>
                  <span aria-hidden className="max-[359px]:hidden">
                    Join waitlist
                  </span>
                  <span aria-hidden className="hidden max-[359px]:block">
                    <Arrow />
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* The one live region: the note, an error, or the confirmation. Always mounted; only its content changes. */}
      <div
        id={statusId}
        role="status"
        aria-live="polite"
        className={cx(
          "flex items-center justify-center gap-2.5 text-center",
          joined ? "h-13 text-[15px] font-semibold tracking-[-0.01em]" : "mt-3 text-[13px]",
          joined ? (dark ? "text-white" : "text-ink") : error ? (dark ? "text-[#ffb4b4]" : "text-[#b91c1c]") : dark ? "text-white/55" : "text-ink-2",
        )}
      >
        {joined && (
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-brand text-white" aria-hidden>
            <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m3.5 8.5 3 3 6-7" />
            </svg>
          </span>
        )}
        <span>{joined ? (state.again ? ALREADY_JOINED : JOINED) : (error ?? note)}</span>
      </div>
    </div>
  );
}

function Arrow() {
  return (
    <svg viewBox="0 0 20 20" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 10h12M11 5l5 5-5 5" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg viewBox="0 0 20 20" className="size-[18px] motion-safe:animate-spin" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M10 3a7 7 0 1 1-7 7" strokeLinecap="round" />
    </svg>
  );
}
