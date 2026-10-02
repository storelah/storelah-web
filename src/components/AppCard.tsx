"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { APP_COLORS, type App, type AppColor } from "@/lib/db/schema";
import type { CollectionWithFields } from "@/lib/apps";
import { formatValue } from "@/lib/format";
import type { PreviewRow } from "@/lib/records";
import { APP_THEMES } from "@/lib/themes";
import { cx } from "@/components/ui";

const ROWS = 6;

/** An app shown as a small desktop browser window with its first table inside, titled underneath. */
export function AppCard({ app, collections, records, fresh }: { app: App; collections: CollectionWithFields[]; records: PreviewRow[]; fresh?: boolean }) {
  const router = useRouter();
  const [color, setColor] = useState<AppColor | null>(app.color);
  const [picking, setPicking] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  // The colour's palette (src/lib/themes.ts) frames the window: title bar and border.
  const theme = color ? APP_THEMES[color] : null;

  const table = collections[0];
  const cols = table?.fields.slice(0, 4) ?? [];
  const rows = table ? records.filter((r) => r.collectionId === table.id).slice(0, ROWS) : [];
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
    <div className="group relative space-y-3" data-bin-target={app.slug}>
      {/* Whole card opens the app; the preview lets clicks through except on the colour picker. */}
      <Link
        href={`/apps/${app.slug}`}
        aria-label={`Open ${app.name}`}
        className="absolute inset-0 rounded-[var(--radius-md)] outline-none focus-visible:ring-4 focus-visible:ring-surface-2"
      />
      <div
        className={cx(
          "pointer-events-none aspect-[16/10] overflow-hidden rounded-[var(--radius-md)] border bg-bg transition duration-300 group-hover:-translate-y-1",
          fresh && !color ? "border-ink" : "border-line",
          !color && "group-hover:border-line-strong",
        )}
        style={theme ? { borderColor: theme.card.border } : undefined}
      >
        <div className="flex items-center gap-3 bg-surface px-3 py-2 transition-colors" style={theme ? { background: theme.card.bar } : undefined}>
          <div ref={picker} className="pointer-events-auto relative">
            <button
              type="button"
              onClick={() => setPicking((p) => !p)}
              aria-label="Window colour"
              aria-expanded={picking}
              className="flex gap-1.5 rounded-full p-1 -m-1 transition hover:bg-bg/70"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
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
          <div className="flex-1 truncate rounded-[var(--radius-pill)] bg-bg px-3 py-0.5 text-center text-[10px] text-ink-3">/apps/{app.slug}</div>
        </div>

        <div className="space-y-2.5 p-4" aria-hidden>
          <p className="truncate text-xs tracking-tight text-ink">{table?.label ?? app.name}</p>
          <div className="overflow-hidden rounded-[8px] border border-line">
            <div className="grid bg-surface text-[9px] font-medium text-ink-3" style={grid}>
              {cols.map((f) => (
                <span key={f.id} className="truncate px-2 py-1.5">
                  {f.label}
                </span>
              ))}
            </div>
            {Array.from({ length: ROWS }, (_, i) => (
              <div key={i} className="grid border-t border-line text-[9px] text-ink-2" style={grid}>
                {cols.map((f) => (
                  <span key={f.id} className="flex h-[22px] items-center truncate px-2">
                    {rows[i] ? formatValue(rows[i].data[f.key], f) : <span className="h-1.5 w-2/3 rounded-full bg-surface" />}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="pointer-events-none flex items-center justify-center gap-2 text-sm font-medium text-ink">
        {theme && <span className="h-2 w-2 rounded-full" style={{ background: theme.swatch }} aria-hidden />}
        {app.name}
        {fresh && <span className="text-xs font-normal text-ink-3">New</span>}
      </p>
    </div>
  );
}
