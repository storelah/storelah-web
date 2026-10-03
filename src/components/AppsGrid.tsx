"use client";

/**
 * The apps grid, with iOS-style deleting:
 *  - hold a card (~0.45 s; right-click on a desktop) and every card starts to shake: edit mode;
 *  - the held card lifts and follows the finger; a trash target rises at the bottom of the screen;
 *  - drop it on the trash and a short confirmation deletes the app (tables, entries, recordings, views);
 *  - in edit mode any card can be dragged at once, or deleted with its × badge; Done, Escape or a tap on
 *    empty space ends it.
 * Taps that end a hold or a drag never open the app. The full typed-name confirmation stays on the
 * Structure tab (DeleteAppSection); dragging to the trash is already a deliberate act.
 * The hold also opens a short menu beside the app (Edit name & icon, Delete app), as on an iPhone: the
 * grid shakes and the options are right there. Moving the finger after the hold closes the menu and drags
 * the app instead. In edit mode a plain tap on an app opens its editor (AppIdentityEditor) directly.
 *
 * On a phone the grid is a home screen: four app icons to a row, each name under its icon (HomeIcon).
 * From `sm` up each app is its window card (AppCard).
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, animate, motion, useMotionValue } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, Delete02Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons";
import Link from "next/link";
import { AppCard } from "@/components/AppCard";
import { AppIcon } from "@/components/AppIcon";
import { AppIdentityEditor } from "@/components/AppIdentityEditor";
import { appIconOf } from "@/lib/app-icons";
import { Button, cx } from "@/components/ui";
import { Modal } from "@/components/ui/Modal";
import type { CollectionWithFields } from "@/lib/apps";
import type { App } from "@/lib/db/schema";
import type { PreviewRow } from "@/lib/records";

/** How long a press must last to start edit mode, in ms. */
const HOLD_MS = 450;
/** Movement, in px, that turns a press into a scroll (before a hold) or into a drag (in edit mode). */
const SLOP = 8;
const SPRING = { type: "spring", stiffness: 420, damping: 32 } as const;

type Press = { slug: string; pointerId: number; x: number; y: number; el: HTMLElement };
/** The long-press menu: which app, and where its tile is on screen. */
type Menu = { app: App; rect: DOMRect };

export function AppsGrid({ apps, collections, records, fresh }: { apps: App[]; collections: CollectionWithFields[]; records: PreviewRow[]; fresh?: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [overTrash, setOverTrash] = useState(false);
  const [confirm, setConfirm] = useState<App | null>(null);
  const [identity, setIdentity] = useState<App | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const dragX = useMotionValue(0);
  const dragY = useMotionValue(0);
  const trash = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClick = useRef(false);
  const editingRef = useRef(false);
  const draggingRef = useRef<string | null>(null);
  // Window listeners are added once per press: stable wrappers that call this render's handlers.
  const handlers = useRef<{ move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; cancel: () => void }>({ move: () => {}, up: () => {}, cancel: () => {} });
  const listeners = useRef({
    move: (e: PointerEvent) => handlers.current.move(e),
    up: (e: PointerEvent) => handlers.current.up(e),
    cancel: () => handlers.current.cancel(),
  });

  const shown = apps.filter((a) => !removed.has(a.slug));

  // Edit mode ends with Escape or a tap outside the cards and the trash bar.
  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || confirm || identity) return;
      if (menu) setMenu(null);
      else setEditing(false);
    };
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element;
      // An open menu closes on any touch outside it; the grid keeps shaking until Done or another tap.
      if (menu) {
        if (!el.closest("[data-app-menu]")) setMenu(null);
        return;
      }
      if (!confirm && !identity && !el.closest("[data-app-shell], [data-trash-bar], [role=dialog]")) setEditing(false);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [editing, confirm, identity, menu]);

  // While a card is dragged, a touch must not scroll the page (non-passive, so preventDefault holds).
  useEffect(() => {
    const block = (e: TouchEvent) => draggingRef.current && e.preventDefault();
    document.addEventListener("touchmove", block, { passive: false });
    return () => document.removeEventListener("touchmove", block);
  }, []);

  function overTrashAt(x: number, y: number) {
    const r = trash.current?.getBoundingClientRect();
    if (!r) return false;
    const pad = 28;
    return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
  }

  function startDrag(slug: string) {
    dragX.set(0);
    dragY.set(0);
    draggingRef.current = slug;
    setDragging(slug);
    suppressClick.current = true;
  }

  function endPress() {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
    press.current = null;
    window.removeEventListener("pointermove", listeners.current.move);
    window.removeEventListener("pointerup", listeners.current.up);
    window.removeEventListener("pointercancel", listeners.current.cancel);
  }

  function onMove(e: PointerEvent) {
    const p = press.current;
    if (!p || e.pointerId !== p.pointerId) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (!draggingRef.current) {
      if (Math.hypot(dx, dy) < SLOP) return;
      // Before the hold fires, movement is a scroll; in edit mode it picks the card up.
      if (!editingRef.current) return endPress();
      startDrag(p.slug);
    }
    // Pulling the held app away means "move it", not "choose from the menu".
    if (menu && Math.hypot(dx, dy) > SLOP * 2) setMenu(null);
    dragX.set(dx);
    dragY.set(dy);
    setOverTrash(overTrashAt(e.clientX, e.clientY));
  }

  function onUp(e: PointerEvent) {
    const p = press.current;
    if (!p || e.pointerId !== p.pointerId) return;
    const slug = draggingRef.current;
    const dropped = slug && overTrashAt(e.clientX, e.clientY);
    endPress();
    if (!slug) return;
    setOverTrash(false);
    if (dropped) {
      setConfirm(apps.find((a) => a.slug === slug) ?? null);
      return; // The card waits on the trash until the person confirms or cancels.
    }
    settle();
  }

  function onCancel() {
    endPress();
    if (draggingRef.current) settle();
  }

  /** The dragged card springs back to its place. */
  function settle() {
    void animate(dragX, 0, SPRING);
    void animate(dragY, 0, SPRING).then(() => {
      draggingRef.current = null;
      setDragging(null);
    });
  }

  function onPointerDown(e: ReactPointerEvent, slug: string) {
    if (e.button !== 0 || (e.target as Element).closest("[data-no-drag]")) return;
    endPress();
    press.current = { slug, pointerId: e.pointerId, x: e.clientX, y: e.clientY, el: e.currentTarget as HTMLElement };
    window.addEventListener("pointermove", listeners.current.move);
    window.addEventListener("pointerup", listeners.current.up);
    window.addEventListener("pointercancel", listeners.current.cancel);
    if (editingRef.current) return;
    const el = e.currentTarget as HTMLElement;
    hold.current = setTimeout(() => {
      hold.current = null;
      editingRef.current = true;
      setEditing(true);
      startDrag(slug);
      openMenu(slug, el);
      navigator.vibrate?.(12);
    }, HOLD_MS);
  }

  function openMenu(slug: string, el: HTMLElement) {
    const app = apps.find((a) => a.slug === slug);
    if (app) setMenu({ app, rect: el.getBoundingClientRect() });
  }

  async function remove(app: App) {
    const res = await fetch(`/api/apps/${encodeURIComponent(app.slug)}`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: app.name }),
    });
    if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not delete the app.");
    setRemoved((prev) => new Set(prev).add(app.slug));
    draggingRef.current = null;
    setDragging(null);
    setConfirm(null);
    if (shown.length <= 1) setEditing(false);
    router.refresh();
  }

  function cancelDelete() {
    setConfirm(null);
    if (draggingRef.current) settle();
  }

  useEffect(() => {
    editingRef.current = editing;
    draggingRef.current = dragging;
    handlers.current = { move: onMove, up: onUp, cancel: onCancel };
  });

  return (
    <>
      {/* Phone: four icons to a row, centred in their columns, as on a home screen. sm and up: window cards. */}
      <div className="grid grid-cols-4 justify-items-center gap-y-7 sm:grid-cols-2 sm:justify-items-stretch sm:gap-x-8 sm:gap-y-10 lg:grid-cols-3">
        {shown.map((a, i) => {
          const isDragged = dragging === a.slug;
          const onTrash = isDragged && (overTrash || confirm?.slug === a.slug);
          return (
            <motion.div
              key={a.id}
              data-app-shell
              // Where an entry filed into this app flies to (CaptureDock): the tile itself, visible on every screen size.
              data-bin-target={a.slug}
              className={cx("relative touch-manipulation select-none [-webkit-touch-callout:none]", isDragged && "z-[70]")}
              style={isDragged ? { x: dragX, y: dragY } : undefined}
              animate={{ scale: isDragged ? (onTrash ? 0.55 : 1.06) : 1, opacity: onTrash && confirm ? 0.5 : 1 }}
              transition={SPRING}
              onPointerDown={(e) => onPointerDown(e, a.slug)}
              // The card is a link: the browser's own link drag would cancel the pointer stream mid-drag.
              onDragStart={(e) => e.preventDefault()}
              onContextMenu={(e) => {
                // Right-click (and Android's long-press menu) enters edit mode and opens the app's menu instead of the browser's.
                e.preventDefault();
                setEditing(true);
                openMenu(a.slug, e.currentTarget as HTMLElement);
              }}
              onClickCapture={(e) => {
                if (suppressClick.current || editing) {
                  e.preventDefault();
                  e.stopPropagation();
                  // A plain tap while the grid shakes opens the app's name, icon and colour.
                  if (editing && !suppressClick.current) setIdentity(a);
                  suppressClick.current = false;
                }
              }}
            >
              <motion.div
                animate={editing && !isDragged ? { rotate: [-1.3, 1.3] } : { rotate: 0 }}
                transition={
                  editing && !isDragged
                    ? { duration: 0.14 + (i % 3) * 0.02, repeat: Infinity, repeatType: "reverse", ease: "easeInOut", delay: (i % 4) * 0.04 }
                    : { duration: 0.15 }
                }
              >
                <HomeIcon app={a} fresh={a.slug === fresh} />
                <div className="hidden sm:block">
                  <AppCard app={a} collections={collections.filter((c) => c.appId === a.id)} records={records} fresh={a.slug === fresh} />
                </div>
              </motion.div>
              <AnimatePresence>
                {editing && !isDragged && (
                  <motion.button
                    type="button"
                    data-no-drag
                    aria-label={`Delete ${a.name}`}
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    transition={SPRING}
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirm(a);
                    }}
                    // On a phone it sits on the icon's top-left corner, as on iOS; on a card, on the card's corner.
                    className="absolute -left-2 -top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-ink text-bg shadow-[0_0_0_3px_var(--color-bg)] max-sm:left-0.5 max-sm:-top-2.5 max-sm:h-6 max-sm:w-6"
                  >
                    <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={2.4} />
                  </motion.button>
                )}
              </AnimatePresence>
            </motion.div>
          );
        })}
      </div>

      <AnimatePresence>
        {editing && !confirm && !identity && (
          <motion.div
            data-trash-bar
            initial={{ y: 120, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 120, opacity: 0 }}
            transition={SPRING}
            // Above the record dock (z-50), which it covers while editing; below the dragged card (z-70).
            className="fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-3 bg-gradient-to-t from-bg via-bg to-bg/0 px-4 pb-[calc(env(safe-area-inset-bottom)+1.75rem)] pt-14"
          >
            <motion.div
              ref={trash}
              animate={{ scale: overTrash ? 1.25 : 1 }}
              transition={SPRING}
              className={cx("flex h-16 w-16 items-center justify-center rounded-full transition-colors", overTrash ? "bg-bad text-white" : "bg-surface-2 text-ink-2")}
              aria-hidden
            >
              <HugeiconsIcon icon={Delete02Icon} size={26} strokeWidth={1.8} />
            </motion.div>
            <p className="text-xs text-ink-3">{dragging ? (overTrash ? "Release to delete" : "Drop here to delete") : "Drag an app here to delete it"}</p>
            <Button size="sm" variant="secondary" onClick={() => setEditing(false)}>
              Done
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {menu && (
          <AppMenu
            key={menu.app.slug}
            menu={menu}
            onEdit={() => {
              setIdentity(menu.app);
              setMenu(null);
            }}
            onDelete={() => {
              setConfirm(menu.app);
              setMenu(null);
            }}
          />
        )}
      </AnimatePresence>

      <ConfirmDelete app={confirm} onCancel={cancelDelete} onConfirm={remove} />
      {identity && <AppIdentityEditor app={identity} open onClose={() => setIdentity(null)} />}
    </>
  );
}

const MENU_W = 224;
const MENU_H = 104;

/**
 * The long-press menu, below the held app (above it when the app is near the bottom of the screen), kept
 * inside the screen's edges. Grows out of the app like iOS's quick actions.
 */
function AppMenu({ menu, onEdit, onDelete }: { menu: Menu; onEdit: () => void; onDelete: () => void }) {
  const { rect } = menu;
  const below = rect.bottom + 10 + MENU_H < window.innerHeight - 16;
  const left = Math.min(Math.max(rect.left + rect.width / 2 - MENU_W / 2, 12), window.innerWidth - MENU_W - 12);
  const top = below ? rect.bottom + 10 : rect.top - 10 - MENU_H;
  const row = "flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[15px] transition active:bg-surface-2 hover:bg-surface";
  return (
    <motion.div
      data-app-menu
      role="menu"
      aria-label={`${menu.app.name} options`}
      initial={{ opacity: 0, scale: 0.85 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.12 } }}
      transition={SPRING}
      style={{ left, top, width: MENU_W, transformOrigin: below ? "top center" : "bottom center" }}
      className="fixed z-[75] divide-y divide-line overflow-hidden rounded-[var(--radius-lg)] border border-line bg-bg"
    >
      <button type="button" role="menuitem" onClick={onEdit} className={cx(row, "text-ink")}>
        Edit name & icon
        <HugeiconsIcon icon={PencilEdit02Icon} size={18} strokeWidth={1.8} />
      </button>
      <button type="button" role="menuitem" onClick={onDelete} className={cx(row, "text-bad")}>
        Delete app
        <HugeiconsIcon icon={Delete02Icon} size={18} strokeWidth={1.8} />
      </button>
    </motion.div>
  );
}

/**
 * An app on the phone home screen: its icon (60px, like iOS) with its name under it in the home-screen label
 * style (system font, 12px, one line, centred, cut off with an ellipsis). A new app gets the blue dot iOS
 * shows beside a just-installed app's name.
 */
function HomeIcon({ app, fresh }: { app: App; fresh: boolean }) {
  const { icon, color } = appIconOf(app);
  return (
    <Link href={`/apps/${app.slug}`} draggable={false} className="flex w-[4.75rem] flex-col items-center gap-[5px] outline-none sm:hidden">
      <AppIcon icon={icon} color={color} size={60} />
      {/* The platform's own UI font (SF Pro on iPhone), like home-screen labels. */}
      <span
        className="flex max-w-full items-center gap-1 text-[12px] leading-[14px] tracking-[-0.005em] text-ink"
        style={{ fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif" }}
      >
        {fresh && <span aria-label="New" className="h-[5px] w-[5px] shrink-0 rounded-full bg-[#0a84ff]" />}
        <span className="truncate">{app.name}</span>
      </span>
    </Link>
  );
}

function ConfirmDelete({ app, onCancel, onConfirm }: { app: App | null; onCancel: () => void; onConfirm: (app: App) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (!app || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(app);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={!!app} onClose={busy ? undefined : onCancel} label={app ? `Delete ${app.name}` : "Delete app"}>
      {app && (
        <div className="space-y-6">
          <div className="space-y-2 pr-8">
            <h2 className="text-2xl font-medium tracking-tight text-balance text-ink">Delete “{app.name}”?</h2>
            <p className="text-base leading-relaxed text-ink-2">Its tables, entries, recordings and views will be removed for good.</p>
          </div>
          {error && <p className="text-sm text-bad">{error}</p>}
          <div className="flex justify-end gap-3">
            <Button variant="secondary" size="lg" onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
            <Button variant="danger" size="lg" onClick={() => void confirm()} disabled={busy} autoFocus>
              {busy ? "Deleting…" : "Delete app"}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
