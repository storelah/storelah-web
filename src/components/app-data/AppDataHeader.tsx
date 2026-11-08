"use client";

/**
 * The top of an app's page on the web, in the app's colour (`poc.html` `.apage.app-hd`: Expenses' blue, To-do's orange,
 * else the app's own): a round glass back button and Connect Claude, the big name in white, and the app's tables as the
 * white switch, one tab per table in the app's order, a lock on the ones only the app writes. The colour runs the full
 * width of the window; what's on it lines up with the page's column. A tab is the URL's `t`, so the server renders that
 * table alone; the switch moves at once and the table follows, scrolled into view on a phone where it runs past the
 * edge. The switch's track is the one white labels read on (headerTrack). `data-bin-target` is where a saved capture
 * flies to.
 */
import Link from "next/link";
import { useEffect, useOptimistic, useRef, useTransition, type CSSProperties, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";
import { headerTrack } from "./colour";
import { useDataNav } from "./DataNav";
import { glass } from "./popover";

export type HeaderTable = { key: string; label: string; locked: boolean };

/** A table only the app writes (`poc.html` I.lock). */
function Lock() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden className="shrink-0">
      <rect x="3" y="7" width="10" height="7.5" rx="2" fill="currentColor" />
      <path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

export function AppDataHeader({
  slug,
  name,
  paper,
  tables,
  shown,
  claude,
}: {
  slug: string;
  name: string;
  /** The header's colour; white on it reads (headerPaper). */
  paper: string;
  tables: HeaderTable[];
  shown: string;
  claude: ReactNode;
}) {
  const { go } = useDataNav();
  const [, startTransition] = useTransition();
  const [picked, setPicked] = useOptimistic(shown);
  const { track, hover } = headerTrack(paper);
  // The picked tab in view: at once on the first paint (a link to Plan on a phone), gliding when it's picked after.
  const scroller = useRef<HTMLDivElement>(null);
  const painted = useRef(false);
  useEffect(() => {
    const box = scroller.current;
    const tab = box?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!box || !tab) return;
    const b = box.getBoundingClientRect();
    const t = tab.getBoundingClientRect();
    // The scroller's own padding (the page's margin on a phone) stays clear on either side.
    const margin = parseFloat(getComputedStyle(box).paddingLeft) || 0;
    const by = t.left < b.left + margin ? t.left - b.left - margin : t.right > b.right - margin ? t.right - b.right + margin : 0;
    if (by) box.scrollBy({ left: by, behavior: painted.current ? "smooth" : "instant" });
    painted.current = true;
  }, [picked]);
  function pick(key: string) {
    if (key === picked) return;
    startTransition(() => {
      setPicked(key);
      // Another table starts clear: its own search, filters and order.
      go(new URLSearchParams({ t: key }));
    });
  }
  return (
    <header data-bin-target={slug} className="relative isolate -mt-8 pb-[18px] pt-3 sm:pb-6 sm:pt-6" style={{ "--paper": paper, "--track": track, "--track-hover": hover } as CSSProperties}>
      {/* The colour, out to both edges of the window without widening the page. */}
      <div aria-hidden className="absolute inset-0 -z-10 bg-[var(--paper)] shadow-[0_0_0_100vmax_var(--paper)] [clip-path:inset(0_-100vmax)]" />
      <div className="flex items-center justify-between gap-3">
        <Link href="/apps" aria-label="Back to apps" title="Back to apps" className={cx("grid h-11 w-11 shrink-0 place-items-center rounded-full", glass)}>
          <HugeiconsIcon icon={ArrowLeft02Icon} size={20} strokeWidth={2} />
        </Link>
        {claude}
      </div>
      <h1 className="mt-4 text-[32px] font-semibold leading-[38px] tracking-[-0.6px] text-paper-ink sm:mt-5 sm:text-[40px] sm:leading-[46px]">{name}</h1>
      {tables.length > 1 && (
        // A narrow phone scrolls the switch sideways rather than wrapping it.
        <div ref={scroller} className="scrollbar-none -mx-4 mt-4 overflow-x-auto px-4 sm:mx-0 sm:mt-5 sm:px-0">
          <div role="tablist" aria-label="Table" className="flex h-10 w-full min-w-max rounded-[12px] bg-[var(--track)] p-[3px] sm:inline-flex sm:w-auto">
            {tables.map((t) => {
              const on = t.key === picked;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => pick(t.key)}
                  className={cx(
                    "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] px-4 text-[16px] leading-[22px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-paper-ink sm:flex-none sm:px-5",
                    on ? "bg-bg font-semibold text-ink" : "font-medium text-paper-ink hover:bg-[var(--track-hover)]",
                  )}
                >
                  {t.locked && <Lock />}
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </header>
  );
}
