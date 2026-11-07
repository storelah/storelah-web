"use client";

/**
 * A full-bleed mesh gradient in the brand's four blues (@mesh-gradient/core, WebGL): made once it nears the screen,
 * paused off screen by the library, static under reduced motion. Until it draws, or where WebGL is missing, the same
 * four colours stand in as a CSS gradient (`.mesh` in marketing.css). A quiet navy shade sits over it (`shade`), so
 * white words on it stay readable where the light cyan drifts past.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { cx } from "@/components/ui";

export const MESH_COLORS: [string, string, string, string] = ["#03045e", "#0077b6", "#00b4d8", "#90e0ef"];

/** The library, loaded once, or null where WebGL is missing (checked once for the page). */
let library: Promise<typeof import("@mesh-gradient/core").MeshGradient | null> | null = null;
const meshGradient = () =>
  (library ??= import("@mesh-gradient/core").then(({ MeshGradient }) => (MeshGradient.isSupported() ? MeshGradient : null)).catch(() => null));

export const MeshBackdrop = forwardRef<HTMLDivElement, { seed: number; className?: string; style?: React.CSSProperties }>(function MeshBackdrop(
  { seed, className, style },
  ref,
) {
  const root = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => root.current!);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let cancelled = false;
    let mesh: { destroy(): void } | null = null;
    let canvas: HTMLCanvasElement | null = null;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        meshGradient().then((MeshGradient) => {
          // Without it, the CSS gradient stays.
          if (cancelled || !MeshGradient) return;
          canvas = document.createElement("canvas");
          canvas.className = "mesh-canvas";
          el.prepend(canvas);
          try {
            mesh = new MeshGradient().init(canvas, { colors: MESH_COLORS, seed, animationSpeed: 0.7, pauseOnOutsideViewport: true, reducedMotion: "auto" });
          } catch {
            canvas.remove();
            canvas = null;
          }
        });
      },
      { rootMargin: "60% 0px" },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
      mesh?.destroy();
      // Browsers allow only a few live WebGL contexts: give this one back.
      const gl = canvas?.getContext("webgl2") ?? canvas?.getContext("webgl");
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      canvas?.remove();
    };
  }, [seed]);

  return <div ref={root} aria-hidden className={cx("mesh", className)} style={style} />;
});
