"use client";

/**
 * One record button for the whole app, so there are never two on screen and captures in flight survive a page
 * change. The layout renders the button once (DockHost); a page that wants it on a computer screen says so by
 * rendering <DockSlot />, inside an app with that app's id so entries are routed among its tables.
 *
 *  - Phones: the button always sits in the bottom tab bar, raised over its notch (MobileTabBar). On an app page it
 *    files into that app; anywhere else the decision model picks the app.
 *  - From sm up: it floats at the bottom centre, only on pages that render a DockSlot (the apps grid and every app).
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { CaptureDock } from "@/components/CaptureDock";

/** null: no page asked for the button. `appId` undefined: the page did, with no app in particular (the apps grid). */
type Slot = { appId?: string } | null;

const DockContext = createContext<{ slot: Slot; setSlot: (slot: Slot) => void } | null>(null);

export function DockProvider({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<Slot>(null);
  return <DockContext.Provider value={{ slot, setSlot }}>{children}</DockContext.Provider>;
}

/**
 * Asks for the record button while this page is mounted. Leaving the page hands it back; React runs the old page's
 * cleanup before the new page's effect, so going from one app to another never ends with no app.
 */
export function DockSlot({ appId }: { appId?: string }) {
  const setSlot = useContext(DockContext)?.setSlot;
  useEffect(() => {
    if (!setSlot) return;
    setSlot({ appId });
    return () => setSlot(null);
  }, [setSlot, appId]);
  // Keeps the end of the page clear of the floating button on a computer screen (phones pad <main> for the tab bar).
  return <div aria-hidden className="h-40 max-sm:hidden" />;
}

/** The button itself, rendered once by the layout for admitted users. */
export function DockHost() {
  const slot = useContext(DockContext)?.slot ?? null;
  return (
    // data-tabbar: steps aside with the tab bar while a build chat has its prompt bar pinned to the bottom (globals.css).
    <div data-tabbar className="contents">
      <CaptureDock appId={slot?.appId} desktop={slot !== null} />
    </div>
  );
}
