"use client";

/**
 * The Build page's templates: the same cards as the gallery (TemplateCard, drawn on the server without its link and
 * handed in), in the gallery's grid, but each card is a choice. Pressing a card picks the template for the prompt bar,
 * pressing the picked one clears it; the picked card gets a quiet blue ring. A small "Details" pill opens the
 * template's page (/templates/[slug]); it shows on hover or focus with a mouse, and always on a touch screen.
 */
import type { ReactNode } from "react";
import { cx } from "@/components/ui";
import Link from "next/link";
import { templateHref } from "./links";

export type PickItem = { slug: string; name: string; icon: string | null; card: ReactNode };

export function TemplatePickGrid({ items, selected, onSelect }: { items: PickItem[]; selected: string | null; onSelect: (item: PickItem) => void }) {
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((i) => {
        const on = selected === i.slug;
        return (
          <div
            key={i.slug}
            className={cx("group relative min-w-0 rounded-[calc(var(--radius-lg)+6px)]", on && "ring-2 ring-data ring-offset-[6px] ring-offset-bg")}
          >
            {i.card}
            <button
              type="button"
              aria-pressed={on}
              aria-label={i.name}
              onClick={() => onSelect(i)}
              className="absolute inset-0 rounded-[var(--radius-lg)] outline-none focus-visible:ring-4 focus-visible:ring-surface-2"
            />
            <Link
              href={templateHref(i.slug)}
              aria-label={`Details of ${i.name}`}
              className="absolute left-3 top-3 rounded-[var(--radius-pill)] border border-line bg-bg/95 px-3 py-1 text-xs text-ink-2 transition outline-none hover:text-ink focus-visible:opacity-100 focus-visible:ring-4 focus-visible:ring-surface-2 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
            >
              Details
            </Link>
          </div>
        );
      })}
    </div>
  );
}
