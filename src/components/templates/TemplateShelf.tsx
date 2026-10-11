"use client";

/**
 * The Build page's "Start with a template", below the prompt like v0's: the heading on the left, the category chips
 * and "Browse all" on the right (on a phone the chips get their own row and scroll sideways), then up to six cards.
 * The chips filter in place; "Browse all" opens /templates on the chosen category. The cards are drawn on the server
 * (TemplateCard) and handed in with their category.
 */
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { CategoryChips, type ChipItem } from "./CategoryChips";
import { templatesHref } from "./links";

export type ShelfItem = { slug: string; category: string; card: ReactNode };

const SHOWN = 6;
const ALL = "all";

export function TemplateShelf({ items, chips }: { items: ShelfItem[]; chips: ChipItem[] }) {
  const [active, setActive] = useState(ALL);
  const shown = (active === ALL ? items : items.filter((i) => i.category === active)).slice(0, SHOWN);

  return (
    <section aria-labelledby="shelf-heading" className="space-y-6">
      {/* One row from lg; below it the chips drop to a row of their own under the heading and Browse all. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-4">
        <h2 id="shelf-heading" className="mr-auto text-xl font-normal tracking-tight text-ink sm:text-2xl">
          Start with a template
        </h2>
        {chips.length > 2 && (
          <CategoryChips items={chips} active={active} onSelect={setActive} label="Template categories" className="order-last w-[calc(100%+2rem)] sm:w-full lg:order-none lg:w-auto" />
        )}
        <Link
          href={templatesHref(active)}
          className="flex shrink-0 items-center gap-0.5 rounded-[var(--radius-pill)] text-sm text-ink-2 transition-colors outline-none hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2"
        >
          Browse all
          <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={1.8} />
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((i) => (
          <div key={i.slug} className="min-w-0">
            {i.card}
          </div>
        ))}
      </div>
    </section>
  );
}
