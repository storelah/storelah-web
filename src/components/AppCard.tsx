"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { App, AppColor, RecordRow } from "@/lib/db/schema";
import type { CollectionWithFields } from "@/lib/apps";
import { formatValue } from "@/lib/aggregate";
import { cx } from "@/components/ui";

const ROWS = 6;

/** Window tint per colour: border, title bar, and the swatch shown in the picker. */
const TINT: Record<AppColor | "none", { border: string; bar: string; swatch: string; label: string }> = {
  none: { border: "border-line", bar: "bg-surface", swatch: "bg-bg ring-1 ring-inset ring-line-strong", label: "No colour" },
  red: { border: "border-red-300", bar: "bg-red-100", swatch: "bg-red-400", label: "Red" },
  yellow: { border: "border-amber-300", bar: "bg-amber-100", swatch: "bg-amber-400", label: "Yellow" },
  green: { border: "border-emerald-300", bar: "bg-emerald-100", swatch: "bg-emerald-400", label: "Green" },
  blue: { border: "border-sky-300", bar: "bg-sky-100", swatch: "bg-sky-400", label: "Blue" },
  purple: { border: "border-violet-300", bar: "bg-violet-100", swatch: "bg-violet-400", label: "Purple" },
};

/** An app shown as a small desktop browser window with its first table inside, titled underneath. */
export function AppCard({ app, collections, records, fresh }: { app: App; collections: CollectionWithFields[]; records: RecordRow[]; fresh?: boolean }) {
  const router = useRouter();
  const [color, setColor] = useState<AppColor | null>(app.color);
  const [picking, setPicking] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const tint = TINT[color ?? "none"];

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
    <div className="group relative space-y-3">
      {/* Whole card opens the app; the preview lets clicks through except on the colour picker. */}
      <Link
        href={`/apps/${app.slug}`}
        aria-label={`Open ${app.name}`}
        className="absolute inset-0 rounded-[var(--radius-md)] outline-none focus-visible:ring-4 focus-visible:ring-surface-2"
      />
      <div
        className={cx(
          "pointer-events-none aspect-[16/10] overflow-hidden rounded-[var(--radius-md)] border bg-bg transition duration-300 group-hover:-translate-y-1",
          fresh && !color ? "border-ink" : tint.border,
          !color && "group-hover:border-line-strong",
        )}
      >
        <div className={cx("flex items-center gap-3 px-3 py-2 transition-colors", tint.bar)}>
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
                {(Object.keys(TINT) as (AppColor | "none")[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="menuitemradio"
                    aria-checked={(color ?? "none") === k}
                    aria-label={TINT[k].label}
                    title={TINT[k].label}
                    onClick={() => pick(k === "none" ? null : k)}
                    className={cx(
                      "h-6 w-6 rounded-full transition hover:scale-110",
                      TINT[k].swatch,
                      (color ?? "none") === k && "outline-2 outline-offset-2 outline-ink",
                    )}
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
        {color && <span className={cx("h-2 w-2 rounded-full", tint.swatch)} aria-hidden />}
        {app.name}
        {fresh && <span className="text-xs font-normal text-ink-3">New</span>}
      </p>
    </div>
  );
}
