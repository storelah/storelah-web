"use client";

/**
 * One record button for the whole app, so there are never two on screen and captures in flight survive a page
 * change. The layout renders the button once (DockHost), on every page; an app page renders <DockSlot /> with that
 * app's id so entries are routed among its tables.
 *
 * The button always sits in the middle of the floating tab bar (TabBar), on every screen size. On an app page (which
 * renders a DockSlot with its id) it files into that app; anywhere else the decision model picks the app.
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
  // <main> is padded for the tab bar on every screen size, so nothing more is needed here.
  return null;
}

/**
 * The button itself, rendered once by the layout for anyone signed in (it asks for the pre-release code when needed).
 * `userId`: the signed-in member, whose capture outbox entries it sends.
 */
export function DockHost({ userId }: { userId: string }) {
  const slot = useContext(DockContext)?.slot ?? null;
  return (
    // data-tabbar: steps aside with the tab bar while a build chat has its prompt bar pinned to the bottom (globals.css).
    <div data-tabbar className="contents">
      <CaptureDock appId={slot?.appId} userId={userId} />
    </div>
  );
}
