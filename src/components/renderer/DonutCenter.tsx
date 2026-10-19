"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { fitFontSize, scaledMeasure } from "@storelah/shared/render/donut";

/** The size text is measured at: widths scale with the font size, so one measurement gives every size. */
const REF_SIZE = 100;

let canvas: HTMLCanvasElement | null = null;

/** The width of `text` at REF_SIZE px in `family` and `weight`, measured on an off-screen canvas. */
function widthAtRef(text: string, family: string, weight: number): number {
  canvas ??= document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return text.length * REF_SIZE * 0.6;
  ctx.font = `${weight} ${REF_SIZE}px ${family}`;
  return ctx.measureText(text).width;
}

/**
 * A donut's total in its hole, over an ECharts pie (ChartComponent): the compact figure (donutCenterValue) at the
 * largest size that fits the hole with room to spare, and "total" under it. The ring's geometry is the pie's own:
 * centred at `centerY` of the box, its hole `holeRatio` of the box's smaller side across. The exact figure stays
 * with the slices' tooltips and is read to screen readers (`full`). Lets the pointer through to the slices.
 */
export function DonutCenter({
  value,
  full,
  height,
  centerY,
  holeRatio,
  color,
  muted,
  caption,
}: {
  value: string;
  full: string;
  height: number;
  /** The ring's centre, as a share of the box height (the pie's `center[1]`). */
  centerY: number;
  /** The hole's diameter as a share of the box's smaller side (the pie's inner radius, a share of half of it). */
  holeRatio: number;
  /** The figure's colour, and the caption's. */
  color: string;
  muted: string;
  caption: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      const diameter = Math.min(el.clientWidth, height) * holeRatio;
      const family = getComputedStyle(el).fontFamily || "sans-serif";
      setSize(fitFontSize(scaledMeasure(widthAtRef(value, family, 500), REF_SIZE), diameter));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [value, height, holeRatio]);
  return (
    <div ref={box} className="pointer-events-none absolute inset-x-0 top-0" style={{ height }}>
      <span className="sr-only">
        {full} {caption}
      </span>
      {size != null && (
        <div aria-hidden className="absolute left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center whitespace-nowrap" style={{ top: `${centerY * 100}%` }}>
          <span className="font-medium tabular-nums tracking-tight" style={{ fontSize: size, lineHeight: 1.2, color }}>
            {value}
          </span>
          <span className="text-xs" style={{ color: muted }}>
            {caption}
          </span>
        </div>
      )}
    </div>
  );
}
