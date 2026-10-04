"use client";

import { usePathname, useRouter } from "next/navigation";
import { useOptimistic, useTransition, type ReactNode } from "react";
import { motion } from "motion/react";
import { DockSlot } from "@/components/DockSlot";
import JellyRadio from "@/components/reactbits/JellyRadio";
import { APP_VIEWS, APP_VIEW_LABELS, type AppViewName } from "@/lib/views";

/**
 * Client shell of an app page: the view switcher and the record button. The view
 * lives in the URL (`?view=`), so the server renders, and queries for, only the
 * view on screen; `children` is that view. Captures are handled entirely by the
 * dock, which refreshes the page when an entry lands.
 */
export function AppView({ appId, view, children }: { appId: string; view: AppViewName; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [, startTransition] = useTransition();
  // The pill moves at once; the content follows when the server has rendered the new view.
  const [shown, setShown] = useOptimistic(view);

  function show(next: AppViewName) {
    startTransition(() => {
      setShown(next);
      router.replace(next === "overview" ? pathname : `${pathname}?view=${next}`, { scroll: false });
    });
  }

  return (
    <div className="space-y-6">
      {/* Scrolls sideways on a narrow phone rather than wrapping; the chips take the app's colour (accent tokens). */}
      <div className="scrollbar-none -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <JellyRadio
          ariaLabel="View"
          items={APP_VIEWS.map((v) => ({ value: v, label: APP_VIEW_LABELS[v] }))}
          value={shown}
          onChange={(v) => show(v as AppViewName)}
          size="md"
          chipColor="var(--color-surface)"
          activeColor="var(--color-accent)"
          textColor="var(--color-ink-2)"
          activeTextColor="var(--color-accent-ink)"
          // JellyRadio pads itself so a chip has room to swell; pull it left so the first chip lines up with the header
          // (only left: the vertical room keeps a swelling chip from being clipped by the scroll row).
          className="-ml-[var(--jr-pad-x)]"
        />
      </div>
      <motion.div key={view} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
        {children}
      </motion.div>
      {/* The record button, filing into this app (rendered once by the layout; see DockSlot). */}
      <DockSlot appId={appId} />
    </div>
  );
}
