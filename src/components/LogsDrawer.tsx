"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Drawer } from "vaul";
import { CaptureLog } from "@/components/CaptureLog";
import { Button, segmented } from "@/components/ui";
import type { CaptureLogPage } from "@/lib/apps";

/**
 * The "Logs" tab in the header. It does not navigate: it raises a drawer (Vaul) over
 * whatever page the user is on, listing everything they have said or typed across all
 * apps, newest first. The list is fetched each time the drawer opens, so it is always
 * current, and a skeleton stands in while it loads.
 */
/** `trigger` and `triggerClassName`: how the button that opens it looks (the header tab by default; the phone tab bar passes its own). */
export function LogsDrawer({ trigger, triggerClassName }: { trigger?: ReactNode; triggerClassName?: string } = {}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<CaptureLogPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setPage(null);
    setError(null);
    try {
      const res = await fetch("/api/captures");
      const json = (await res.json()) as CaptureLogPage & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Could not load your logs.");
      setPage(json);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Drawer.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void load();
      }}
    >
      {/* Lit only on the full Logs page: opening the drawer does not leave the page the user is on. */}
      <Drawer.Trigger className={triggerClassName ?? segmented.item(path.startsWith("/logs"))}>{trigger ?? "Logs"}</Drawer.Trigger>
      <Drawer.Portal>
        {/* Above the floating record button (z-50). */}
        <Drawer.Overlay className="fixed inset-0 z-[60] bg-ink/25 backdrop-blur-[2px]" />
        <Drawer.Content
          aria-describedby="logs-about"
          className="fixed inset-x-0 bottom-0 z-[60] mx-auto flex h-[86dvh] w-full max-w-4xl flex-col rounded-t-[var(--radius-xl)] border border-b-0 border-line bg-bg outline-none"
        >
          <Drawer.Handle className="mt-3 shrink-0 bg-surface-2!" />
          <div className="flex shrink-0 items-start justify-between gap-4 px-5 pb-4 pt-4 sm:px-8">
            <div>
              <Drawer.Title className="text-2xl font-normal tracking-tight text-ink">Logs</Drawer.Title>
              <Drawer.Description id="logs-about" className="mt-1 text-sm text-ink-2">
                Everything you have said or typed, across all your apps. Open a row to hear it again.
              </Drawer.Description>
            </div>
            <Drawer.Close asChild>
              <Button variant="secondary" size="sm">
                Close
              </Button>
            </Drawer.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-10 sm:px-8">
            {error ? (
              <div className="surface-muted flex flex-col items-center gap-3 px-6 py-10 text-center text-sm text-ink-2">
                {error}
                <Button size="sm" variant="secondary" onClick={() => void load()}>
                  Try again
                </Button>
              </div>
            ) : page ? (
              <>
                <CaptureLog initial={page} />
                <p className="mt-4 text-center text-xs text-ink-3">
                  <Drawer.Close asChild>
                    <Link href="/logs" className="underline-offset-4 hover:text-ink hover:underline">
                      Open as a page
                    </Link>
                  </Drawer.Close>
                </p>
              </>
            ) : (
              <LogSkeleton />
            )}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

/** The shape of the log table while it loads: a header bar and rows of soft placeholders. */
function LogSkeleton() {
  const widths = ["72%", "54%", "81%", "46%", "66%", "58%", "75%", "50%"];
  return (
    <div role="status" aria-label="Loading your logs" className="animate-pulse overflow-hidden rounded-[var(--radius-md)] border border-line">
      <div className="flex items-center gap-4 bg-surface px-4 py-3">
        <span className="h-2.5 w-10 rounded-full bg-line-strong/60" />
        <span className="ml-auto h-2.5 w-12 rounded-full bg-line-strong/60" />
        <span className="w-4" />
      </div>
      {widths.map((w, i) => (
        <div key={i} className="flex items-center gap-4 border-t border-line px-4 py-4">
          <span className="h-4 w-4 shrink-0 rounded-full bg-surface-2" />
          <span className="min-w-0 flex-1">
            <span className="block h-3 rounded-full bg-surface-2" style={{ width: w }} />
          </span>
          <span className="h-6 w-16 shrink-0 rounded-full bg-surface-2" />
          <span className="h-3 w-3 shrink-0 rounded-full bg-surface-2" />
        </div>
      ))}
    </div>
  );
}
