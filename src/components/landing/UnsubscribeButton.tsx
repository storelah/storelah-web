"use client";

import { useState } from "react";

/** The /unsubscribe page's one action: confirm, then the result. Same button as the landing's "Join waitlist". */
export function UnsubscribeButton({ id, token }: { id: number; token: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");

  async function confirm() {
    setState("busy");
    try {
      const res = await fetch(`/api/waitlist/unsubscribe?id=${id}&t=${encodeURIComponent(token)}`, { method: "POST" });
      setState(res.ok ? "done" : "error");
    } catch {
      setState("error");
    }
  }

  if (state === "done") return <Unsubscribed />;

  return (
    <>
      <h1 className="text-balance text-[2rem] font-bold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[2.5rem]">Unsubscribe from storelah emails?</h1>
      <p className="mt-4 text-[15px] leading-6 text-ink-2">You will be taken off the waitlist and will not get any more email from us.</p>
      <button
        type="button"
        onClick={confirm}
        disabled={state === "busy"}
        className="mt-8 flex h-11 items-center justify-center rounded-full bg-brand px-6 text-[13px] font-semibold uppercase tracking-[0.06em] text-white transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-wait disabled:opacity-70"
      >
        {state === "busy" ? "Unsubscribing" : "Unsubscribe"}
      </button>
      <p role="status" className="mt-4 min-h-5 text-[13px] text-[#b91c1c]">
        {state === "error" ? "That did not work. Try again, or write to team@storelah.com." : ""}
      </p>
    </>
  );
}

/** The result, also shown straight away when the link is opened again after unsubscribing. */
export function Unsubscribed() {
  return (
    <>
      <h1 className="text-balance text-[2rem] font-bold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[2.5rem]">You are unsubscribed.</h1>
      <p className="mt-4 text-[15px] leading-6 text-ink-2">You will not get any more email from storelah. You can join the waitlist again at any time.</p>
    </>
  );
}
