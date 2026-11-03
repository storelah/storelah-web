"use client";

/**
 * "New app" on the Apps page, on a phone: arrives spelled out as "New app +" so it is noticed, then folds into a round
 * "+" beside the title. It opens the templates gallery, where every new app starts. Mounted with the page, so it unfolds and folds again each time the Apps page is opened.
 * The fold is a CSS transition of the label's width inside the button's own box: nothing else on the page moves.
 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { PlusSignIcon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";

/** How long "New app" stays spelled out after the page opens. */
const FOLD_MS = 1600;

export function NewAppButton({ className }: { className?: string }) {
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setFolded(true), FOLD_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Link
      href="/templates"
      aria-label="New app"
      className={cx(
        "flex h-11 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-pill)] bg-surface-2 text-sm font-medium text-ink outline-none transition-[padding] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] focus-visible:ring-4 focus-visible:ring-surface-2",
        folded ? "w-11 px-0" : "px-4",
        className,
      )}
    >
      <span
        aria-hidden
        className={cx(
          "overflow-hidden whitespace-nowrap transition-[max-width,opacity,margin] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
          folded ? "mr-0 max-w-0 opacity-0" : "mr-1.5 max-w-24 opacity-100",
        )}
      >
        New app
      </span>
      <HugeiconsIcon icon={PlusSignIcon} size={18} strokeWidth={2} className="shrink-0" />
    </Link>
  );
}
