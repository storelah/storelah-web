"use client";

/**
 * The docs sidebar: a BranchedMenu over the page's sections (DOC_SECTIONS) that follows the scroll position. The entry whose
 * section has passed the line under the header is active; its section unfolds and the one left behind folds.
 * Picking an entry scrolls to it, and the spy pauses until that scroll ends so the highlight does not
 * flick through every section on the way.
 *
 * Below lg the menu would sit above the page and scroll away, so it is pinned under the header instead, showing just
 * where the reader is (the section and the entry, in the same branched style); tapping it unfolds the whole menu.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";
import BranchedMenu from "@/components/reactbits/BranchedMenu";
import { docIds, type DocSection } from "./catalog";

/** Distance from the top of the window, in px, that a section must pass to become active: the header plus a margin. */
const LINE = 120;

/**
 * The line below lg: under the menu pinned there, wherever it settles: its sticky offset plus its folded height
 * (`folded`, recorded while folded). Neither its live position (not yet stuck at the top of the page) nor its live
 * height (still folding back just after a pick from the full list) would do.
 */
function lineFor(pinned: HTMLElement | null, folded: number) {
  // The pinned menu itself is hidden from lg; the aside around it never is, so test the menu, then measure the aside.
  if (!pinned?.offsetParent) return LINE;
  const bar = pinned.closest("aside") ?? pinned;
  return (parseFloat(getComputedStyle(bar).top) || 0) + (folded || bar.offsetHeight) + 16;
}

export function DocsNav({ sections }: { sections: DocSection[] }) {
  const ids = useMemo(() => docIds(sections), [sections]);
  const [active, setActive] = useState(ids[0]);
  const [open, setOpen] = useState(false);
  const locked = useRef(false);
  const pinned = useRef<HTMLDivElement>(null);
  const folded = useRef(0);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      if (locked.current) return;
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const line = lineFor(pinned.current, folded.current);
      let current = ids[0];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      }
      setActive(atBottom ? ids[ids.length - 1] : current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    // Demos (charts) settle their height after loading and move the sections without a scroll event.
    const ro = new ResizeObserver(onScroll);
    ro.observe(document.body);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [ids]);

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
    setOpen(false);
    // Below lg the section must clear the pinned menu, which a fixed scroll margin cannot know.
    const bar = pinned.current?.closest("aside");
    if (bar && pinned.current?.offsetParent) {
      // The open list sits in the page flow above the sections; they move up by however much it shrinks as it folds.
      const shrink = folded.current ? bar.offsetHeight - folded.current : 0;
      window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - shrink - lineFor(pinned.current, folded.current) + 8, behavior: "smooth" });
    } else el.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(null, "", `#${value}`);
  }

  const menu = { onSelect: (value: string) => go(value), color: "#0a0a0a", accentColor: "#0a0a0a", lineColor: "#e5e5e8", rowHeight: 34, fontSize: 14 };
  // The pinned menu's height while folded, for lineFor; re-measured as it settles (fonts, a longer entry name).
  useEffect(() => {
    const el = pinned.current?.closest("aside") ?? pinned.current;
    if (!el || open) return;
    const ro = new ResizeObserver(() => (folded.current = el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  const section = sections.find((sec) => (sec.children ? sec.children.some((c) => c.value === active) : sec.value === active)) ?? sections[0];
  const here = [section.children ? { ...section, children: section.children.filter((c) => c.value === active) } : section];

  return (
    <>
      <div ref={pinned} className="lg:hidden">
        <div className="flex items-start justify-between gap-3">
          {/* Keyed by the entry, so the trimmed menu redraws its branch for each new place rather than folding. */}
          {open ? <BranchedMenu {...menu} items={sections} active={active} defaultOpen={sections.indexOf(section)} width={260} /> : <BranchedMenu key={active} {...menu} items={here} active={active} defaultOpen={0} width={260} />}
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label={open ? "Close the contents" : "All sections"}
            className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-3 transition hover:bg-surface-2"
          >
            <HugeiconsIcon icon={ArrowDown01Icon} size={18} strokeWidth={1.8} className={cx("transition-transform", open && "rotate-180")} />
          </button>
        </div>
      </div>
      <div className="max-lg:hidden">
        <BranchedMenu {...menu} items={sections} active={active} defaultOpen={0} width={220} />
      </div>
    </>
  );
}
