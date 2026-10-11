"use client";

/**
 * One component's docs entry: its name, and its examples as an Embla carousel (swipe on a phone, drag or the arrows
 * beside the name on a desktop). The examples arrive pre-rendered from the server. A slide mounts when it is the one
 * shown or next to it, then stays, so a chart entry starts one ECharts instance rather than one per example and the
 * next slide is ready before it slides in. The stage takes the height of the slide shown, not the tallest.
 * A single example gets no arrows.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import useEmblaCarousel from "embla-carousel-react";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { cx } from "@/components/ui";

export type DocVariant = {
  name: string;
  node: ReactNode;
  /** Wider than the default stage (a year heatmap, a board). */
  wide?: boolean;
};

function Arrow({ dir, disabled, onClick }: { dir: "prev" | "next"; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === "prev" ? "Previous example" : "Next example"}
      className="flex h-8 w-8 items-center justify-center rounded-full border border-line text-ink-2 transition hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-30"
    >
      <HugeiconsIcon icon={dir === "prev" ? ArrowLeft01Icon : ArrowRight01Icon} size={16} strokeWidth={1.8} />
    </button>
  );
}

export function VariantCarousel({ title, variants }: { title: string; variants: DocVariant[] }) {
  const [viewport, api] = useEmblaCarousel({ align: "start", duration: 22 });
  const [index, setIndex] = useState(0);
  const [mounted, setMounted] = useState(() => new Set([0, 1]));
  const [edges, setEdges] = useState({ prev: false, next: variants.length > 1 });
  const slides = useRef<(HTMLDivElement | null)[]>([]);
  const [height, setHeight] = useState<number>();

  const onSelect = useCallback(() => {
    if (!api) return;
    const i = api.selectedScrollSnap();
    setIndex(i);
    setEdges({ prev: api.canScrollPrev(), next: api.canScrollNext() });
    setMounted((m) => (m.has(i - 1) && m.has(i) && m.has(i + 1) ? m : new Set([...m, i - 1, i, i + 1])));
  }, [api]);

  useEffect(() => {
    // The initial state already matches the first slide; Embla reports every move after that.
    if (!api) return;
    api.on("select", onSelect).on("reInit", onSelect);
    return () => {
      api.off("select", onSelect).off("reInit", onSelect);
    };
  }, [api, onSelect]);

  // Follow the shown slide's height, including later changes (a chart that settles after loading).
  useEffect(() => {
    const el = slides.current[index];
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [index]);

  const many = variants.length > 1;
  const current = variants[index] ?? variants[0];
  if (!current) return null;

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="min-w-0 truncate text-xl font-normal tracking-tight text-ink">{title}</h3>
        {many ? (
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden text-sm text-ink-3 sm:inline" aria-live="polite">
              {current.name}
            </span>
            <span className="text-xs tabular-nums text-ink-3">
              {index + 1}/{variants.length}
            </span>
            <Arrow dir="prev" disabled={!edges.prev} onClick={() => api?.scrollPrev()} />
            <Arrow dir="next" disabled={!edges.next} onClick={() => api?.scrollNext()} />
          </div>
        ) : null}
      </div>
      {many ? <p className="-mt-2 text-sm text-ink-3 sm:hidden">{current.name}</p> : null}
      <div
        ref={many ? viewport : undefined}
        className="overflow-hidden transition-[height] duration-300 ease-out"
        style={many && height ? { height } : undefined}
        aria-roledescription={many ? "carousel" : undefined}
        aria-label={many ? `${title} examples` : undefined}
      >
        <div className="flex items-start">
          {variants.map((v, i) => (
            <div
              key={v.name}
              ref={(el) => {
                slides.current[i] = el;
              }}
              className="min-w-0 shrink-0 grow-0 basis-full pr-4"
              role={many ? "group" : undefined}
              aria-roledescription={many ? "slide" : undefined}
              aria-label={many ? `${i + 1} of ${variants.length}: ${v.name}` : undefined}
              aria-hidden={many && i !== index ? true : undefined}
            >
              <div className={cx("min-w-0", !v.wide && "max-w-xl")}>{mounted.has(i) ? v.node : null}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
