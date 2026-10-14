"use client";

/**
 * The Build page's templates: the same cards as the gallery (TemplateCard, drawn on the server without its link and
 * handed in), in the gallery's grid, but each card opens the template's preview on the Build page (BuildPrompt's
 * TemplatePreviewSheet), where it is used or customised. The picked one gets a quiet blue ring.
 */
import type { ReactNode } from "react";
import { cx } from "@/components/ui";

export type PickItem = { slug: string; name: string; icon: string | null; card: ReactNode };

export function TemplatePickGrid({ items, selected, onOpen }: { items: PickItem[]; selected: string | null; onOpen: (item: PickItem) => void }) {
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((i) => {
        const on = selected === i.slug;
        return (
          <div key={i.slug} className={cx("relative min-w-0 rounded-[calc(var(--radius-lg)+6px)]", on && "ring-2 ring-data ring-offset-[6px] ring-offset-bg")}>
            {i.card}
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={on ? `${i.name} (picked): preview` : `Preview ${i.name}`}
              onClick={() => onOpen(i)}
              className="absolute inset-0 rounded-[var(--radius-lg)] outline-none focus-visible:ring-4 focus-visible:ring-surface-2"
            />
          </div>
        );
      })}
    </div>
  );
}
