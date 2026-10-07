"use client";

/**
 * A glass loupe like iOS's text-selection magnifier: a capsule that shows the page under it magnified, with a bright
 * rim, a soft refracted edge, a specular highlight and a floating shadow.
 *
 * The magnification is real in every browser. An SVG displacement map through `backdrop-filter: url()` only draws in
 * Chromium (Safari accepts it and paints nothing; Firefox drops the whole backdrop-filter), so the lens does not use
 * one. Instead it holds a copy of the page's <main> (a plain DOM clone, inert, no ids, no bin targets), scaled up and
 * positioned so the point under the lens's centre stays put: P - C = MAGNIFY * (Q - C). The copy follows every scroll
 * frame and any transform on the lens (the record button's press and voice pulse), and is re-cloned, throttled, when
 * the page changes. Only compositor-friendly writes (one transform) happen per frame, and the frame loop stops once
 * nothing moves.
 *
 * The material (tint, rim, edge blur, highlight) is CSS that every engine composites the same way.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { cx } from "@/components/ui";

/** How much the lens magnifies the page under it. */
const MAGNIFY = 1.4;
/** At most one re-clone per this many ms while the page keeps changing (an animating grid mutates every frame). */
const RECLONE_MS = 250;
/** Frames without movement before the follow loop stops. */
const IDLE_FRAMES = 20;

/** Position and size come from `className` (e.g. `absolute inset-0` inside the button). */
export function GlassLens({ dark, className, children }: { dark?: boolean; className?: string; children?: ReactNode }) {
  const view = useRef<HTMLSpanElement>(null);
  useMirror(view);

  return (
    <span className={cx("glass-lens isolate block overflow-hidden rounded-full", dark && "glass-lens-dark", className)}>
      {/* The page, magnified. Plain white where nothing is under the lens, as on the page itself. */}
      <span ref={view} aria-hidden className="glass-lens-view absolute inset-0 overflow-hidden rounded-full bg-bg" />
      {/* The edge bends light: a blur that grows toward the rim, over the magnified page. */}
      <span aria-hidden className="glass-lens-edge absolute inset-0 rounded-full" />
      {/* Tint, rim and highlight. */}
      <span aria-hidden className="glass-lens-tint absolute inset-0 rounded-full" />
      <span aria-hidden className="glass-lens-shine absolute inset-0 rounded-full" />
      <span className="relative flex h-full w-full items-center justify-center">{children}</span>
    </span>
  );
}

/** Keeps a magnified copy of <main> inside `view`, aligned with the page under it. */
function useMirror(view: React.RefObject<HTMLSpanElement | null>) {
  useEffect(() => {
    const host = view.current;
    const source = document.querySelector("main");
    if (!host || !source) return;

    let clone: HTMLElement | null = null;
    let frame = 0;
    let idle = 0;
    let last = "";
    let lastClone = 0;
    let pending: ReturnType<typeof setTimeout> | null = null;

    function build() {
      pending = null;
      lastClone = performance.now();
      const next = source!.cloneNode(true) as HTMLElement;
      next.removeAttribute("id");
      // Nothing in the copy may be found by the page's own lookups: ids, the targets captures fly into, the tab bar hook.
      next.querySelectorAll("[id], [data-bin-target], [data-tabbar], [autofocus]").forEach((el) => {
        el.removeAttribute("id");
        el.removeAttribute("data-bin-target");
        el.removeAttribute("data-tabbar");
        el.removeAttribute("autofocus");
      });
      next.inert = true;
      next.setAttribute("aria-hidden", "true");
      Object.assign(next.style, { position: "absolute", left: "0", top: "0", margin: "0", transformOrigin: "0 0", pointerEvents: "none" });
      next.style.width = `${source!.offsetWidth}px`;
      if (clone) host!.replaceChild(next, clone);
      else host!.appendChild(next);
      clone = next;
      last = "";
      place();
    }

    function schedule() {
      if (pending) return;
      pending = setTimeout(build, Math.max(0, RECLONE_MS - (performance.now() - lastClone)));
    }

    /** One transform: scale MAGNIFY/k (k: the lens's own scale) and translate so the lens's centre stays fixed. */
    function place() {
      if (!clone) return false;
      const r = source!.getBoundingClientRect();
      const v = host!.getBoundingClientRect();
      const w = host!.offsetWidth;
      const h = host!.offsetHeight;
      if (!w || !h) return false;
      const k = v.width / w;
      const s = MAGNIFY / k;
      const cx = v.left + v.width / 2;
      const cy = v.top + v.height / 2;
      const tx = w / 2 + s * (r.left - cx);
      const ty = h / 2 + s * (r.top - cy);
      const key = `${tx.toFixed(2)},${ty.toFixed(2)},${s.toFixed(4)}`;
      if (key === last) return false;
      last = key;
      clone.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${s})`;
      return true;
    }

    function loop() {
      idle = place() ? 0 : idle + 1;
      frame = idle < IDLE_FRAMES ? requestAnimationFrame(loop) : 0;
    }

    /** Follow until things settle: scrolling, resizing, the lens springing or pulsing. */
    function wake() {
      idle = 0;
      if (!frame) frame = requestAnimationFrame(loop);
    }

    build();
    const mutations = new MutationObserver(schedule);
    mutations.observe(source, { subtree: true, childList: true, attributes: true, characterData: true });
    const sizes = new ResizeObserver(() => {
      if (clone) clone.style.width = `${source.offsetWidth}px`;
      wake();
    });
    sizes.observe(source);
    sizes.observe(host);
    window.addEventListener("scroll", wake, { passive: true, capture: true });
    window.addEventListener("resize", wake);
    // The lens's own transform (press spring, voice pulse) is not an event; any pointer or key activity wakes the loop.
    window.addEventListener("pointerdown", wake, { passive: true });
    window.addEventListener("pointerup", wake, { passive: true });
    window.addEventListener("keydown", wake);
    wake();

    return () => {
      cancelAnimationFrame(frame);
      if (pending) clearTimeout(pending);
      mutations.disconnect();
      sizes.disconnect();
      window.removeEventListener("scroll", wake, { capture: true });
      window.removeEventListener("resize", wake);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("pointerup", wake);
      window.removeEventListener("keydown", wake);
      clone?.remove();
    };
  }, [view]);
}
