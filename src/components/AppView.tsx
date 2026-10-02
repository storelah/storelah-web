"use client";

import { usePathname, useRouter } from "next/navigation";
import { useOptimistic, useTransition, type ReactNode } from "react";
import { motion } from "motion/react";
import { CaptureDock } from "@/components/CaptureDock";
import { Segmented } from "@/components/ui";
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
      <Segmented stretch label="View" items={APP_VIEWS.map((v) => ({ value: v, label: APP_VIEW_LABELS[v] }))} value={shown} onChange={show} />
      <motion.div key={view} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
        {children}
      </motion.div>
      <CaptureDock appId={appId} />
    </div>
  );
}
