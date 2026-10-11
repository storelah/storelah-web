"use client";

/**
 * Page filter chips over one select or boolean field: "All", then one chip per choice. Toggling rewrites this field's
 * `?f=` values in the URL (src/lib/page-filters.ts), keeping every other search param (`?view=`, other fields'
 * filters), with router.replace in a transition: the server re-renders the page, and every card on the same collection
 * re-streams narrowed by the new filters (records.ts pageWhere). Several chips at once match either (OR).
 *
 * The chips move at once (useOptimistic); the cards follow when the server has rendered. The row scrolls sideways
 * on a phone instead of wrapping.
 */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { PAGE_FILTER_PARAM } from "@/lib/page-filters";
import { shortNumber } from "@/lib/format";
import { cx, Eyebrow } from "@/components/ui";

export type FilterChoice = { value: string; label: string };

/** The next set of values after tapping `value` ("" is All). Picking every choice is the same as All. */
function toggle(active: string[], value: string, all: number): string[] {
  if (value === "") return [];
  const next = active.includes(value) ? active.filter((v) => v !== value) : [...active, value];
  return next.length >= all ? [] : next;
}

/** The chip row itself, driven by props: used by the URL-bound FilterChips and by the docs demo (local state). */
export function FilterChipsView({
  title,
  choices,
  active,
  counts,
  onToggle,
  busy,
}: {
  title: string;
  choices: FilterChoice[];
  /** The values currently selected; none is "All". */
  active: string[];
  /** Entries per choice value (ignoring this field's own filter), or none to hide counts. */
  counts?: Record<string, number>;
  onToggle: (value: string) => void;
  busy?: boolean;
}) {
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : undefined;
  const items: (FilterChoice & { n?: number })[] = [{ value: "", label: "All", n: total }, ...choices.map((c) => ({ ...c, n: counts ? (counts[c.value] ?? 0) : undefined }))];
  return (
    <div className="surface min-w-0 px-4 py-3 sm:px-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <div className="shrink-0">
          <Eyebrow>{title}</Eyebrow>
        </div>
        <div
          role="group"
          aria-label={title}
          aria-busy={busy || undefined}
          className="scrollbar-none -mx-4 flex min-w-0 flex-1 gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0"
        >
          {items.map((c) => {
            const on = c.value === "" ? active.length === 0 : active.includes(c.value);
            return (
              <button
                key={c.value || "(all)"}
                type="button"
                aria-pressed={on}
                onClick={() => onToggle(c.value)}
                className={cx(
                  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-pill)] px-3.5 text-sm font-medium whitespace-nowrap transition active:scale-[0.97] focus-visible:ring-4 focus-visible:ring-surface-2 focus-visible:outline-none",
                  on ? "bg-accent text-accent-ink" : "bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
                )}
              >
                {c.label}
                {c.n != null && <span className={cx("text-xs tabular-nums", on ? "opacity-70" : "text-ink-3")}>{shortNumber(c.n).short}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * The live chips. `active` comes from the server's parsed filters (validated), so a stale or invalid `?f=` never
 * shows as selected. Writes the qualified form `<collection>.<field>:<value>`; on toggle it also drops this field's
 * bare-form values (`<field>:<value>`), which would otherwise keep narrowing this collection.
 */
export function FilterChips({
  title,
  collection,
  field,
  choices,
  active,
  counts,
}: {
  title: string;
  /** The collection's key and the field's key, as the URL names them. */
  collection: string;
  field: string;
  choices: FilterChoice[];
  active: string[];
  counts?: Record<string, number>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(active);

  function onToggle(value: string) {
    const next = toggle(shown, value, choices.length);
    const mine = (v: string) => v.startsWith(`${collection}.${field}:`) || v.startsWith(`${field}:`);
    const params = new URLSearchParams(searchParams.toString());
    const kept = params.getAll(PAGE_FILTER_PARAM).filter((v) => !mine(v));
    params.delete(PAGE_FILTER_PARAM);
    for (const v of kept) params.append(PAGE_FILTER_PARAM, v);
    for (const v of next) params.append(PAGE_FILTER_PARAM, `${collection}.${field}:${v}`);
    const query = params.toString();
    startTransition(() => {
      setShown(next);
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  }

  return <FilterChipsView title={title} choices={choices} active={shown} counts={counts} onToggle={onToggle} busy={pending} />;
}

/** The same chips on local state only: never touches the URL. For the docs and previews. */
export function LocalFilterChips({ title, choices, counts, initial = [] }: { title: string; choices: FilterChoice[]; counts?: Record<string, number>; initial?: string[] }) {
  const [active, setActive] = useState(initial);
  return <FilterChipsView title={title} choices={choices} active={active} counts={counts} onToggle={(v) => setActive((a) => toggle(a, v, choices.length))} />;
}
