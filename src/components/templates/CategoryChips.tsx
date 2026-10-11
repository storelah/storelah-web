/**
 * The category chips over a template gallery: "All", then each category that has templates, then "Yours" when the
 * reader has any. One row that scrolls sideways on a phone (bleeding to the screen edges) and wraps on wider screens.
 * Either links (`hrefFor`, the /templates page, which filters on ?category=) or buttons (`onSelect`, the Build page's
 * shelf, which filters in place). No state of its own, so it renders on the server or inside a client component.
 */
import Link from "next/link";
import { cx } from "@/components/ui";

export type ChipItem = { value: string; label: string };

const chip = (active: boolean) =>
  cx(
    "flex h-9 shrink-0 items-center rounded-[var(--radius-pill)] px-4 text-sm whitespace-nowrap transition-colors outline-none focus-visible:ring-4 focus-visible:ring-surface-2",
    active ? "bg-accent font-medium text-accent-ink" : "bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
  );

export function CategoryChips({
  items,
  active,
  hrefFor,
  onSelect,
  label = "Categories",
  className,
}: {
  items: ChipItem[];
  active: string;
  hrefFor?: (value: string) => string;
  onSelect?: (value: string) => void;
  label?: string;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cx("scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0", className)}>
      {items.map((it) => {
        const on = it.value === active;
        return hrefFor ? (
          <Link key={it.value} href={hrefFor(it.value)} scroll={false} aria-current={on ? "true" : undefined} className={chip(on)}>
            {it.label}
          </Link>
        ) : (
          <button key={it.value} type="button" aria-pressed={on} onClick={() => onSelect?.(it.value)} className={chip(on)}>
            {it.label}
          </button>
        );
      })}
    </div>
  );
}
