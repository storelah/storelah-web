"use client";

/**
 * A generative example with the prompt behind it: under the component, a padded box with the prompt, slanted and
 * quiet, and a "Copy prompt" button on the same row. Geist has no italic face and some browsers (Safari)
 * will not fake one, so the quote is slanted with a skew instead: same font, same slant everywhere.
 */
import { useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";

export function PromptedExample({ prompt, children }: { prompt: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  }

  return (
    <div className="space-y-4">
      {children}
      <figure className="flex items-center gap-4 rounded-[var(--radius-lg)] bg-surface px-6 py-6 sm:px-8">
        <blockquote className="min-w-0 flex-1 -skew-x-[8deg] text-center text-base leading-relaxed text-ink-3">“{prompt}”</blockquote>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label="Copy prompt"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-bg px-3 py-1.5 text-xs font-medium text-ink-2 transition hover:text-ink"
        >
          <HugeiconsIcon icon={copied ? Tick02Icon : Copy01Icon} size={14} strokeWidth={2} />
          {copied ? "Copied" : "Copy prompt"}
        </button>
      </figure>
    </div>
  );
}
