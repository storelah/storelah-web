"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { APP_COLORS, type App, type AppColor } from "@/lib/db/schema";
import type { CollectionWithFields } from "@/lib/apps";
import { APP_THEMES } from "@/lib/themes";
import { AppIcon } from "@/components/AppIcon";
import { cx } from "@/components/ui";
import { appIconOf } from "@/lib/app-icons";

const ROWS = 6;

/** The card width, in px, at which the window is drawn at full size. Narrower cards scale the whole drawing down. */
const DESIGN_WIDTH = 304;

/** An app shown as a small browser window drawn as a skeleton (no entries) with its 3D icon on the top-right corner, titled underneath. */
export function AppCard({ app, collections, fresh }: { app: App; collections: CollectionWithFields[]; fresh?: boolean }) {
  const router = useRouter();
  const [color, setColor] = useState<AppColor | null>(app.color);
  const [picking, setPicking] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  // The colour's palette (src/lib/themes.ts) tints the window's address bar on a phone, its title bar on wider screens.
  const theme = color ? APP_THEMES[color] : null;

  // Only the first table's shape is drawn (its name and columns), never its entries.
  const table = collections[0];
  const cols = table?.fields.slice(0, 4) ?? [];
  const grid = { gridTemplateColumns: `repeat(${Math.max(cols.length, 1)}, minmax(0, 1fr))` };

  useEffect(() => {
    if (!picking) return;
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !picker.current?.contains(e.target as Node)) setPicking(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [picking]);

  async function pick(next: AppColor | null) {
    const prev = color;
    setColor(next);
    setPicking(false);
    const res = await fetch(`/api/apps/${encodeURIComponent(app.slug)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ color: next }),
    });
    if (!res.ok) setColor(prev);
    else router.refresh();
  }

  return (
    // data-bin-target: where an entry filed into this app flies to after a capture (see CaptureDock).
    <div className="group relative space-y-2 sm:space-y-3" data-bin-target={app.slug}>
      {/* Whole card opens the app; the preview lets clicks through except on the colour picker. */}
      <Link
        href={`/apps/${app.slug}`}
        aria-label={`Open ${app.name}`}
        draggable={false}
        className="absolute inset-0 rounded-[var(--radius-md)] outline-none focus-visible:ring-4 focus-visible:ring-surface-2"
      />
      {/*
        The window is a drawing in units of --u: 1px at the design width, proportionally less in a
        narrower card (two across on a phone). Spacing utilities follow it through --spacing; font
        sizes and the few fixed lengths are written in --u directly. The container sits one level up
        so the window itself can use the unit. The page's own white behind a very light border, and
        no data inside: a phone draws a plain skeleton, wider screens the first table's columns over
        skeleton rows.
      */}
      <div className="@container pointer-events-none relative">
      <div
        className="aspect-[16/10] overflow-hidden rounded-[calc(var(--u)*18)] border border-surface-2 bg-bg transition duration-300 group-hover:-translate-y-1 group-hover:border-line sm:rounded-[calc(var(--u)*14)]"
        style={
          {
            "--u": `min(1px, calc(100cqw / ${DESIGN_WIDTH}))`,
            "--spacing": "calc(var(--u) * 4)",
            "--bar": theme?.card.bar ?? "var(--color-surface)",
          } as CSSProperties
        }
      >
        <div className="flex items-center gap-4 px-4 pt-4 transition-colors sm:gap-3 sm:bg-[var(--bar)] sm:px-3 sm:py-2">
          {/* Usable from the sm breakpoint up; on a phone the dots are too small to tap and the colour is set inside the app. */}
          <div ref={picker} className="relative sm:pointer-events-auto">
            <button
              type="button"
              onClick={() => setPicking((p) => !p)}
              aria-label="Window colour"
              aria-expanded={picking}
              className="flex gap-1.5 rounded-full p-1 -m-1 transition hover:bg-bg/70"
            >
              <span className="h-3 w-3 rounded-full bg-[#ff5f57] sm:h-2.5 sm:w-2.5" />
              <span className="h-3 w-3 rounded-full bg-[#febc2e] sm:h-2.5 sm:w-2.5" />
              <span className="h-3 w-3 rounded-full bg-[#28c840] sm:h-2.5 sm:w-2.5" />
            </button>
            {picking && (
              <div role="menu" className="absolute left-0 top-full mt-2 flex gap-2 rounded-[var(--radius-pill)] border border-line bg-bg p-2">
                {([null, ...APP_COLORS] as (AppColor | null)[]).map((k) => (
                  <button
                    key={k ?? "none"}
                    type="button"
                    role="menuitemradio"
                    aria-checked={color === k}
                    aria-label={k ? APP_THEMES[k].label : "No colour"}
                    title={k ? APP_THEMES[k].label : "No colour"}
                    onClick={() => pick(k)}
                    className={cx(
                      "h-6 w-6 rounded-full transition hover:scale-110",
                      !k && "bg-white ring-1 ring-inset ring-zinc-300",
                      color === k && "outline-2 outline-offset-2 outline-zinc-900",
                    )}
                    style={k ? { background: APP_THEMES[k].swatch } : undefined}
                  />
                ))}
              </div>
            )}
          </div>
          {/* The address bar: a tinted pill on a phone, the app's address on wider screens where the title bar carries the tint. */}
          <div className="h-[calc(var(--u)*18)] flex-1 truncate rounded-full bg-[var(--bar)] sm:h-auto sm:bg-bg sm:px-3 sm:py-0.5 sm:text-center sm:text-[length:calc(var(--u)*10)] sm:text-ink-3">
            <span className="max-sm:hidden">/apps/{app.slug}</span>
          </div>
        </div>

        <div className="space-y-4 px-5 pt-8 sm:hidden" aria-hidden>
          <div className="h-[calc(var(--u)*8)] w-full rounded-full bg-surface-2" />
          <div className="h-[calc(var(--u)*7)] w-full rounded-full bg-surface" />
          <div className="h-[calc(var(--u)*7)] w-full rounded-full bg-surface" />
        </div>

        <div className="space-y-2.5 p-4 max-sm:hidden" aria-hidden>
          <p className="truncate text-[length:calc(var(--u)*12)] leading-[1.33] tracking-tight text-ink">{table?.label ?? app.name}</p>
          <div className="overflow-hidden rounded-[calc(var(--u)*8)] border border-surface-2">
            <div className="grid bg-surface text-[length:calc(var(--u)*9)] font-medium text-ink-3" style={grid}>
              {cols.map((f) => (
                <span key={f.id} className="truncate px-2 py-1.5">
                  {f.label}
                </span>
              ))}
            </div>
            {Array.from({ length: ROWS }, (_, i) => (
              <div key={i} className="grid border-t border-surface-2" style={grid}>
                {cols.map((f) => (
                  <span key={f.id} className="flex h-[calc(var(--u)*22)] items-center px-2">
                    <span className="h-[calc(var(--u)*6)] w-2/3 rounded-full bg-surface" />
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
      {/* Overlaps the window's corner and lifts with it; a small badge sized from the card, a touch larger on a phone where
          the card itself is small. */}
      <AppIcon
        icon={appIconOf(app).icon}
        size="var(--icon)"
        className="absolute -right-[3cqw] -top-[5cqw] drop-shadow-[0_4px_8px_rgb(0_0_0/0.1)] transition duration-300 [--icon:15cqw] group-hover:-translate-y-1 sm:-top-[4.5cqw] sm:[--icon:12cqw]"
      />
      </div>
      {/* Inline, so on a narrow card the dot stays beside the first word when the name wraps. */}
      <p className="pointer-events-none text-center text-xs leading-tight font-medium text-ink sm:text-sm">
        {theme && <span className="mr-1.5 mb-0.5 inline-block h-2 w-2 rounded-full align-middle sm:mr-2" style={{ background: theme.swatch }} aria-hidden />}
        {app.name}
        {fresh && <span className="ml-1.5 text-xs font-normal text-ink-3 sm:ml-2">New</span>}
      </p>
    </div>
  );
}
