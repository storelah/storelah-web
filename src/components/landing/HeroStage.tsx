"use client";

/**
 * The hero's phone (HeroPhone.tsx, drawn as before) and, on a wide screen, the one row beside it that shows what the
 * phone just saved: when the phone's capture is saved, the row comes in level with it (kept above the fold), and it
 * fades out where it stands when the loop clears the capture. In the light blue of a new row, with the phone's own
 * words for the entry.
 */
import { useRef, useState } from "react";
import { HeroPhone } from "@/components/landing/HeroPhone";
import { HERO_SAVED } from "@/lib/landing";
import { cx } from "@/components/ui";

export function HeroStage() {
  const wrap = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  // Where the row stands and whether it shows, apart: when the loop clears it, it fades out where it stood.
  const [saved, setSaved] = useState({ top: 0, shown: false });

  const onCapture = (state: "saved" | "reset", at?: DOMRect) => {
    const el = wrap.current;
    if (state === "reset" || !at || !el) {
      setSaved((s) => ({ ...s, shown: false }));
      return;
    }
    const box = el.getBoundingClientRect();
    const h = row.current?.offsetHeight || 66;
    const section = el.closest("section")?.getBoundingClientRect();
    const fold = Math.min(section?.bottom ?? window.innerHeight, window.innerHeight) - box.top;
    setSaved({ top: Math.max(0, Math.min(at.top + at.height / 2 - box.top - h / 2, fold - h - 12)), shown: true });
  };

  return (
    <div ref={wrap} className="relative">
      <HeroPhone onCapture={onCapture} />
      <div
        ref={row}
        aria-hidden
        style={{ top: saved.top }}
        className={cx(
          "pointer-events-none absolute right-[calc(100%+18px)] z-[2] hidden w-max items-center gap-3.5 rounded-2xl border border-[#cddcfb] bg-[#eaf1ff] py-3 pl-3.5 pr-[18px] text-left font-[family-name:var(--font-geist-sans)] text-ink shadow-[0_14px_34px_-18px_rgb(10_10_10/0.3),0_2px_6px_-2px_rgb(10_10_10/0.06)] transition-[opacity,transform] duration-[450ms] ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none min-[960px]:flex",
          saved.shown ? "translate-x-0 opacity-100" : "translate-x-3.5 opacity-0",
        )}
      >
        <svg viewBox="0 0 24 24" className="size-6 shrink-0" fill="none" stroke="#16a34a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <path d="m8 12.5 2.8 2.8L16.2 9.6" />
        </svg>
        <span className="grid min-w-0 flex-1 gap-px">
          <span className="text-[16px] font-medium leading-[22px]">{HERO_SAVED.item}</span>
          <span className="whitespace-nowrap text-[13px] leading-[18px] text-ink-2">{HERO_SAVED.note}</span>
        </span>
        <span className="shrink-0 text-[16px] font-medium leading-[22px] tabular-nums">{HERO_SAVED.value}</span>
      </div>
    </div>
  );
}
