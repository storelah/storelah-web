"use client";

/**
 * The docs sidebar: a BranchedMenu over DOC_SECTIONS that follows the scroll position. The entry whose
 * section has passed the line under the header is active; its section unfolds and the one left behind folds.
 * Picking an entry scrolls to it, and the spy pauses until that scroll ends so the highlight does not
 * flick through every section on the way.
 */
import { useEffect, useRef, useState } from "react";
import BranchedMenu from "@/components/reactbits/BranchedMenu";
import { DOC_IDS, DOC_SECTIONS } from "./catalog";

/** Distance from the top of the window, in px, that a section must pass to become active: the header plus a margin. */
const LINE = 120;

export function DocsNav() {
  const [active, setActive] = useState(DOC_IDS[0]);
  const locked = useRef(false);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      if (locked.current) return;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      let current = DOC_IDS[0];
      for (const id of DOC_IDS) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= LINE) current = id;
      }
      setActive(atBottom ? DOC_IDS[DOC_IDS.length - 1] : current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    // Demos (charts, sandboxed views) settle their height after loading and move the sections without a scroll event.
    const ro = new ResizeObserver(onScroll);
    ro.observe(document.body);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  function go(value: string) {
    const el = document.getElementById(value);
    if (!el) return;
    setActive(value);
    locked.current = true;
    const unlock = () => {
      locked.current = false;
      window.removeEventListener("scrollend", unlock);
    };
    window.addEventListener("scrollend", unlock);
    // Browsers without scrollend, or a target already in place (no scroll happens), unlock after a moment.
    setTimeout(unlock, 1200);
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(null, "", `#${value}`);
  }

  return (
    <BranchedMenu
      items={DOC_SECTIONS}
      active={active}
      defaultOpen={0}
      onSelect={(value) => go(value)}
      color="#0a0a0a"
      accentColor="#0a0a0a"
      lineColor="#e5e5e8"
      width={220}
      rowHeight={34}
      fontSize={14}
    />
  );
}
