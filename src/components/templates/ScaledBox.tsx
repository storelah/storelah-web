"use client";

/**
 * Lays its content out at `width` px and scales it down (a CSS transform, so nothing inside re-lays out) to the box's
 * own width: a whole page drawn as a picture, as on a template card. Cut off at the box's height (the caller sizes the
 * box, e.g. an aspect ratio), with a soft fade at the bottom. Until it has measured itself, it assumes `guess` px.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "@/components/ui";

export function ScaledBox({ width, guess = 320, className, children }: { width: number; guess?: number; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(guess / width);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);

  return (
    <div ref={box} className={cx("relative overflow-hidden", className)}>
      <div className="absolute left-0 top-0 origin-top-left" style={{ width, transform: `scale(${scale})` }}>
        {children}
      </div>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-1/5 bg-gradient-to-t from-bg to-transparent" />
    </div>
  );
}
