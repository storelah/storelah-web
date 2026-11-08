"use client";

/**
 * A small popover's open state: closed again by a press outside `ref` or by Escape. Escape from inside it puts focus
 * back on the button that opened it (`trigger`), as `done` does after a single choice, so the keyboard never lands on
 * the page's top. The Claude button's and each filter's popover use it. `glass` is the round frosted button on an app's
 * coloured header (`poc.html` `.glassbtn` on `.apage.app-hd .abar`): white at .8 over a blur, a hairline highlight on
 * its top edge, dark ink.
 */
import { useEffect, useRef, useState } from "react";

export function usePopover<T extends HTMLElement>() {
  const [open, setOpen] = useState(false);
  const ref = useRef<T>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        const inside = !!ref.current?.contains(document.activeElement);
        setOpen(false);
        if (inside) trigger.current?.focus();
        return;
      }
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  /** Closes it and puts focus back on its button. */
  function done() {
    setOpen(false);
    trigger.current?.focus();
  }
  return { open, setOpen, ref, trigger, done };
}

export const glass =
  "bg-white/80 text-[#0a0a0a] backdrop-blur-[16px] backdrop-saturate-150 shadow-[inset_0_1px_0_rgba(255,255,255,.95),inset_0_0_0_.5px_rgba(255,255,255,.5),0_1px_2px_rgba(0,0,0,.16)] transition hover:bg-white/95 outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--paper)]";

/** A menu's panel under its button. */
export const menuPanel = "absolute top-full z-30 mt-2 min-w-52 rounded-[var(--radius-lg)] border border-line bg-bg p-1.5 text-ink";
