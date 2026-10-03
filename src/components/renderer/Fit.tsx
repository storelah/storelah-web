"use client";

/**
 * Lays its content out at `width` px and, when its column is narrower (a half-width bento tile on a phone),
 * shrinks it as a whole with CSS zoom: text, spacing and layout keep their proportions instead of wrapping or
 * overflowing. Never enlarges. Zoom (unlike a transform) also shrinks the layout box, so the tile's height
 * follows. Not for charts or iframes, which size themselves to their box.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

export function Fit({ width, children }: { width: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // The outer box is never zoomed, so its width is the column's and the measure is stable.
    const ro = new ResizeObserver(([entry]) => setZoom(Math.min(1, entry.contentRect.width / width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);

  return (
    <div ref={box} className="flex min-w-0 grow flex-col">
      <div className="flex grow flex-col *:grow" style={zoom < 0.995 ? { zoom } : undefined}>
        {children}
      </div>
    </div>
  );
}
