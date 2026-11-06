"use client";

/**
 * storelah's connector link on /claude, in the waitlist's pill: the link (selectable as one piece) and Copy, which says
 * "Copied" for a moment. Settings → Connected AIs has the app's own version (src/components/connect/ConnectedAisClient.tsx).
 */
import { useEffect, useState } from "react";

/** How long "Copied" shows before the button reads "Copy" again. */
const COPIED_MS = 1500;

export function ConnectorLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(t);
  }, [copied]);

  return (
    <div className="flex h-13 w-full max-w-[25rem] items-center gap-2 rounded-full border border-grey-2 bg-white p-1 pl-5">
      <span className="min-w-0 flex-1 select-all truncate text-[14px] font-medium tracking-[-0.01em] text-ink sm:text-[15px]">{url}</span>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          } catch {
            setCopied(false);
          }
        }}
        className="flex h-11 shrink-0 items-center rounded-full bg-grey-1 px-5 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink transition-colors hover:bg-grey-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}
