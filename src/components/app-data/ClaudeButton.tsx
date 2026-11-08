"use client";

/**
 * Connect Claude on an app's header (README "To-do → Overview": back, Connect Claude, Settings). The connection is the
 * account's, not the app's. Not connected: a glass pill that opens Claude with storelah filled in (claudeConnectUrl), in
 * a new tab. Connected: "Claude" with a green dot, opening what it may do and Manage (Profile, Connected AIs). Plain
 * text: no Claude mark or colours (brand rule).
 */
import Link from "next/link";
import { useId } from "react";
import { cx } from "@/components/ui";
import { glass, menuPanel, usePopover } from "./popover";

const pill = "flex h-11 items-center gap-2 rounded-full px-4 text-[15px] font-medium leading-5";

export function ClaudeButton({ connectUrl, allows }: { connectUrl: string; /** What Claude may do; null when it isn't connected. */ allows: string[] | null }) {
  const { open, setOpen, ref, trigger } = usePopover<HTMLDivElement>();
  const panel = useId();
  if (!allows) {
    return (
      <a href={connectUrl} target="_blank" rel="noopener noreferrer" className={cx(pill, glass)}>
        Connect Claude
      </a>
    );
  }
  return (
    <div ref={ref} className="relative">
      <button ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panel : undefined} aria-label="Claude connected" onClick={() => setOpen((o) => !o)} className={cx(pill, glass)}>
        <span className="h-2 w-2 rounded-full bg-[#1baf7a]" aria-hidden />
        Claude
      </button>
      {open && (
        <div id={panel} role="dialog" aria-label="Claude" className={cx(menuPanel, "right-0 w-64 space-y-3 p-4")}>
          <p className="flex items-center gap-2 text-[15px] font-medium">
            <span className="h-2 w-2 rounded-full bg-[#1baf7a]" aria-hidden />
            Connected
          </p>
          {allows.length > 0 && (
            <ul className="space-y-1 text-sm text-ink-2">
              {allows.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
          <Link href="/profile#connected-ais" className="inline-flex h-9 items-center rounded-full bg-surface px-4 text-sm font-medium transition hover:bg-surface-2">
            Manage
          </Link>
        </div>
      )}
    </div>
  );
}
