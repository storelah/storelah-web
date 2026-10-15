"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, ArrowLeft02Icon, PaintBoardIcon } from "@hugeicons/core-free-icons";
import { AppTile } from "@/components/AppIcon";
import { AppIdentityEditor } from "@/components/AppIdentityEditor";
import { cx } from "@/components/ui";
import { appIconOf } from "@/lib/app-icons";
import type { App, AppColor } from "@/lib/db/schema";
import { APP_COLORS } from "@storelah/shared/domain/enums";
import { APP_THEMES } from "@/lib/themes";

type HeaderApp = Pick<App, "slug" | "name" | "description" | "color" | "themed" | "icon" | "iconColor">;

/**
 * The top of an app page: a round back button, the app's icon and title, and a chevron that unfolds the details:
 * the description, and the palette button for the app's colour, which is hidden until then. Deleting the app lives on the Structure tab
 * (DeleteAppSection). `data-bin-target` marks where a saved entry flies to after a capture.
 */
export function AppHeader({ app }: { app: HeaderApp }) {
  const [about, setAbout] = useState(false);
  const [editing, setEditing] = useState(false);
  const look = appIconOf(app);
  return (
    <div data-bin-target={app.slug}>
      <div className="flex items-start gap-1.5">
        {/* Back to the apps grid: icon only, the same round button as the rest of the header. */}
        <Link
          href="/apps"
          aria-label="Back to apps"
          title="Back to apps"
          className="-ml-1 mr-1 mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface text-ink-2 transition outline-none hover:bg-surface-2 hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2 sm:mt-1"
        >
          <HugeiconsIcon icon={ArrowLeft02Icon} size={18} strokeWidth={1.8} />
        </Link>
        {/* The app's home-screen icon; tapping it edits the name, icon and colour. */}
        <button
          type="button"
          onClick={() => setEditing(true)}
          aria-label="Edit name and icon"
          title="Edit name and icon"
          className="mr-1.5 mt-0.5 shrink-0 rounded-[11px] transition outline-none hover:opacity-90 focus-visible:ring-4 focus-visible:ring-surface-2 sm:mt-1"
        >
          <AppTile icon={look.icon} className="w-11" />
        </button>
        <h1 className="min-w-0 text-3xl font-normal tracking-tight text-ink sm:text-4xl">{app.name}</h1>
        <button
            type="button"
            aria-expanded={about}
            aria-controls="app-about"
            aria-label={about ? "Hide details" : "Show details"}
            onClick={() => setAbout((o) => !o)}
            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-3 transition outline-none hover:bg-surface hover:text-ink focus-visible:ring-4 focus-visible:ring-surface-2 sm:mt-1"
          >
            <HugeiconsIcon icon={ArrowDown01Icon} size={18} strokeWidth={1.8} className={cx("transition-transform duration-200", about && "rotate-180")} />
          </button>
        {/* The palette (colour settings) comes out only with the details, so the header stays clean. */}
        <AnimatePresence initial={false}>
          {about && (
            <motion.div
              key="palette"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              transition={{ type: "spring", stiffness: 420, damping: 30 }}
              className="ml-auto shrink-0 pl-2"
            >
              <AppSettings app={app} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <AppIdentityEditor app={app} open={editing} onClose={() => setEditing(false)} />
      <AnimatePresence initial={false}>
        {about && app.description && (
          <motion.div
            id="app-about"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
            className="overflow-hidden"
          >
            <p className="max-w-2xl pb-2 pt-3 text-sm leading-relaxed text-ink-3">{app.description}</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * This app's appearance: its colour, and whether that colour is used inside the app. A colour
 * changes the app's components only (tabs, buttons, switches, charts); the page stays white.
 * Switched off, the app looks like an uncoloured one and the colour shows only on its card.
 */
function AppSettings({ app }: { app: HeaderApp }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [color, setColor] = useState<AppColor | null>(app.color);
  const [themed, setThemed] = useState(app.themed);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  /** Applies at once, saves in the background, and puts things back if the save fails. */
  async function save(next: { color?: AppColor | null; themed?: boolean }) {
    const before = { color, themed };
    if ("color" in next) setColor(next.color ?? null);
    if (next.themed != null) setThemed(next.themed);
    setError(null);
    const res = await fetch(`/api/apps/${encodeURIComponent(app.slug)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(next) });
    if (!res.ok) {
      setColor(before.color);
      setThemed(before.themed);
      setError("Could not save that. Try again.");
      return;
    }
    router.refresh(); // the server re-renders the page with the new template
  }

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="App settings"
        title="App settings"
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "flex h-10 w-10 items-center justify-center rounded-full transition outline-none focus-visible:ring-4 focus-visible:ring-surface-2",
          open ? "bg-surface-2 text-ink" : "bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
        )}
      >
        <HugeiconsIcon icon={PaintBoardIcon} size={18} strokeWidth={1.8} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="App settings"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
            className="absolute right-0 top-full z-30 mt-2 w-72 origin-top-right space-y-5 rounded-[var(--radius-lg)] border border-line bg-bg p-5"
          >
            <div className="space-y-2.5">
              <p className="text-sm text-ink">Colour</p>
              <div role="radiogroup" aria-label="App colour" className="flex gap-2.5">
                {([null, ...APP_COLORS] as (AppColor | null)[]).map((k) => (
                  <button
                    key={k ?? "none"}
                    type="button"
                    role="radio"
                    aria-checked={color === k}
                    aria-label={k ? APP_THEMES[k].label : "No colour"}
                    title={k ? APP_THEMES[k].label : "No colour"}
                    onClick={() => save({ color: k })}
                    className={cx("h-7 w-7 rounded-full transition hover:scale-110", !k && "bg-white ring-1 ring-inset ring-zinc-300", color === k && "outline-2 outline-offset-2 outline-ink")}
                    style={k ? { background: APP_THEMES[k].swatch } : undefined}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-4">
                <span id="use-colour" className="text-sm text-ink">
                  Colour this app
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={themed}
                  aria-labelledby="use-colour"
                  disabled={!color}
                  onClick={() => save({ themed: !themed })}
                  className="flex shrink-0 items-center gap-2 text-xs text-ink-2 outline-none disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span className="w-5 text-right">{themed ? "Yes" : "No"}</span>
                  <span className={cx("flex h-6 w-10 items-center rounded-full p-0.5 transition-colors", themed && color ? "bg-accent" : "bg-surface-2")}>
                    <motion.span layout transition={{ type: "spring", stiffness: 500, damping: 34 }} className={cx("h-5 w-5 rounded-full bg-bg", themed && "ml-auto")} />
                  </span>
                </button>
              </div>
              <p className="text-xs leading-relaxed text-ink-3">
                {!color
                  ? "Pick a colour first."
                  : themed
                    ? "Tabs, buttons and charts take the colour. The background stays white."
                    : "This app looks plain. Its colour shows only on its card."}
              </p>
            </div>
            {error && <p className="text-xs text-bad">{error}</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
