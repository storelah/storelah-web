"use client";

/**
 * A component's own menu, opened by holding it (touch, ~0.5 s) or right-clicking it (mouse), at the pointer.
 * Styled like the Settings menu. It offers "Delete", which removes the component from the app's page after a
 * confirmation; the table and its entries are kept (removeComponent).
 *
 * The wrapper is `display: contents`, so it adds no box and the page grid lays out the component as before.
 * Inputs keep their own long-press and right-click. A coded view's iframe cannot bubble events out, so its
 * runtime posts the gesture and CodeView re-dispatches it here as a "component-menu" event.
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon } from "@hugeicons/core-free-icons";
import { Button, cx } from "@/components/ui";
import { Modal } from "@/components/ui/Modal";
import { DRAG_EVENT } from "./SortableBento";

const HOLD_MS = 500;
const SLOP = 10;
const MENU_W = 240;
const MENU_H = 128;
const EDITABLE = "input, textarea, select, [contenteditable=true]";

const item = "flex w-full items-center gap-3 rounded-[var(--radius-md)] px-3 py-2.5 text-left text-sm transition";

export type MenuPoint = { x: number; y: number };

export function ComponentMenu({ id, title, kind, children }: { id: string; title: string; kind: string; children: ReactNode }) {
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  const [at, setAt] = useState<MenuPoint | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // From a coded view's iframe, through CodeView.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const open = (e: Event) => {
      e.stopPropagation();
      setAt((e as CustomEvent<MenuPoint>).detail);
    };
    el.addEventListener("component-menu", open);
    return () => el.removeEventListener("component-menu", open);
  }, []);

  // A hold that turns into a drag (SortableBento) moves the tile instead: the menu it opened closes.
  useEffect(() => {
    const close = () => setAt(null);
    window.addEventListener(DRAG_EVENT, close);
    return () => window.removeEventListener(DRAG_EVENT, close);
  }, []);

  // The open menu closes on a press outside it, Escape, a scroll or a resize.
  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    const onDown = (e: PointerEvent) => !panel.current?.contains(e.target as Node) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, { passive: true });
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close);
      window.removeEventListener("resize", close);
    };
  }, [at]);

  function cancelPress() {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }

  async function remove() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/components/${id}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) {
      setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not delete it.");
      return;
    }
    setConfirming(false);
    router.refresh();
  }

  const left = at ? Math.max(8, Math.min(at.x, window.innerWidth - MENU_W - 8)) : 0;
  const top = at ? Math.max(8, Math.min(at.y, window.innerHeight - MENU_H - 8)) : 0;

  return (
    <div
      ref={root}
      className="contents [-webkit-touch-callout:none] [@media(pointer:coarse)]:select-none"
      onContextMenu={(e) => {
        if ((e.target as Element).closest(EDITABLE)) return;
        e.preventDefault();
        cancelPress();
        setAt({ x: e.clientX, y: e.clientY });
      }}
      onPointerDown={(e) => {
        // A mouse has right-click; holding is for touch and pens.
        if (e.pointerType === "mouse" || (e.target as Element).closest(EDITABLE)) return;
        cancelPress();
        const { clientX: x, clientY: y } = e;
        press.current = {
          x,
          y,
          timer: setTimeout(() => {
            press.current = null;
            suppressClick.current = true;
            navigator.vibrate?.(12);
            setAt({ x, y });
          }, HOLD_MS),
        };
      }}
      onPointerMove={(e) => press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > SLOP && cancelPress()}
      onPointerUp={cancelPress}
      onPointerCancel={cancelPress}
      onClickCapture={(e) => {
        // The tap that ends a hold must not also press whatever is under the finger.
        if (!suppressClick.current) return;
        suppressClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {children}
      {/* Portalled only while open, so nothing is rendered outside the page during hydration. */}
      {at &&
        createPortal(
          <motion.div
            ref={panel}
            role="menu"
            aria-label={`${title} options`}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
            className="fixed z-[80] origin-top-left rounded-[var(--radius-lg)] border border-line bg-bg p-1.5"
            style={{ left, top, width: MENU_W }}
          >
            <div className="px-3 pb-2 pt-2.5">
              <p className="truncate text-sm font-medium text-ink">{title}</p>
              <p className="truncate text-xs text-ink-3">{kind}</p>
            </div>
            <div className="mx-3 my-1.5 border-t border-line" />
            <button
              type="button"
              role="menuitem"
              autoFocus
              onClick={() => {
                setAt(null);
                setError(null);
                setConfirming(true);
              }}
              className={cx(item, "text-bad hover:bg-bad/10")}
            >
              <HugeiconsIcon icon={Delete02Icon} size={17} strokeWidth={1.8} />
              Delete
            </button>
          </motion.div>,
          document.body,
        )}
      <Modal open={confirming} onClose={busy ? undefined : () => setConfirming(false)} label={`Delete ${title}`}>
        <div className="space-y-6">
          <div className="space-y-2 pr-8">
            <h2 className="text-2xl font-medium tracking-tight text-balance text-ink">Delete “{title}”?</h2>
            <p className="text-base leading-relaxed text-ink-2">It comes off this page. The entries it shows are kept.</p>
          </div>
          {error && <p className="text-sm text-bad">{error}</p>}
          <div className="flex justify-end gap-3">
            <Button variant="secondary" size="lg" onClick={() => setConfirming(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="danger" size="lg" onClick={() => void remove()} disabled={busy}>
              {busy ? "Deleting…" : "Delete"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
