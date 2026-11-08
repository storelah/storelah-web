"use client";

/**
 * A small popover's open state: closed again by a press outside `ref`, by Escape, or when Tab takes focus out of it
 * (focus moving between its own buttons, or back to its trigger, keeps it open). Escape from inside it puts focus back
 * on the button that opened it (`trigger`), as `done` does after a single choice, so the keyboard never lands on the
 * page's top. The Claude button's and each filter's popover use it. `glass` is the round frosted button on an app's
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
    // Only focus that lands somewhere else closes it: none at all (a press on its own padding) is the press's to judge.
    const root = ref.current;
    const leave = (e: FocusEvent) => {
      const to = e.relatedTarget as Node | null;
      if (to && !root?.contains(to)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    root?.addEventListener("focusout", leave);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
      root?.removeEventListener("focusout", leave);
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
  "bg-bg/80 text-ink backdrop-blur-[16px] backdrop-saturate-150 shadow-[inset_0_1px_0_color-mix(in_srgb,var(--color-bg)_95%,transparent),inset_0_0_0_.5px_color-mix(in_srgb,var(--color-bg)_50%,transparent),0_1px_2px_color-mix(in_srgb,var(--color-ink)_16%,transparent)] transition hover:bg-bg/95 outline-none focus-visible:ring-2 focus-visible:ring-paper-ink focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--paper)]";

/** A menu's panel under its button. */
export const menuPanel = "absolute top-full z-30 mt-2 min-w-52 rounded-[var(--radius-lg)] border border-line bg-bg p-1.5 text-ink";
