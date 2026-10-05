"use client";

/**
 * A short notice at the foot of the screen that something was done, with Undo: "3 entries deleted · Undo".
 * It closes itself after `ms` (the same window the Fuse button gives), on Undo, or on its close button. Above the
 * phone tab bar and record button, centred on wider screens.
 */
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, Tick02Icon } from "@hugeicons/core-free-icons";

export type UndoToastState = { id: number; message: string } | null;

const noop = () => () => {};

export function UndoToast({ toast, ms, onUndo, onClose }: { toast: UndoToastState; ms: number; onUndo: () => void; onClose: () => void }) {
  // Each new toast gets its full time, however often the parent re-renders.
  const expire = useEffectEvent(onClose);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(expire, ms);
    return () => clearTimeout(timer);
  }, [toast, ms]);

  // Portalled only after hydration: the server has no document.body to render into.
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  if (!mounted) return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(7.5rem+env(safe-area-inset-bottom))] z-[90] flex justify-center px-4 sm:bottom-8">
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            role="status"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="pointer-events-auto flex items-center gap-3 rounded-[var(--radius-pill)] border border-line bg-bg py-2 pl-4 pr-2 text-sm text-ink shadow-[0_12px_32px_-12px_rgb(0_0_0/0.25)]"
          >
            <HugeiconsIcon icon={Tick02Icon} size={16} strokeWidth={2.2} className="text-ok" />
            <span>{toast.message}</span>
            <button type="button" onClick={onUndo} className="rounded-[var(--radius-pill)] px-3 py-1.5 font-medium text-ink transition hover:bg-surface-2">
              Undo
            </button>
            <button type="button" onClick={onClose} aria-label="Dismiss" className="flex h-7 w-7 items-center justify-center rounded-full text-ink-3 transition hover:bg-surface-2">
              <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={2} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>,
    document.body,
  );
}
