"use client";

/**
 * The landing page's scroll choreography (anime.js). Every `[data-reveal]` element inside fades and rises into place,
 * staggered 80 ms apart, 500 ms ease-out, the first time the block scrolls into view. With reduced motion nothing
 * moves: the CSS shows the elements as they are. (The hero uses a CSS entrance instead, so it never waits for script.)
 */
import { useEffect, useRef } from "react";
import { animate, stagger } from "animejs";

export function Reveal({
  className,
  children,
  as: Tag = "div",
  id,
}: {
  className?: string;
  children: React.ReactNode;
  as?: "div" | "section" | "header" | "footer";
  id?: string;
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const targets = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (!targets.length || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let anim: ReturnType<typeof animate> | null = null;
    const play = () => {
      anim = animate(targets, {
        opacity: { from: 0, to: 1 },
        y: { from: 16, to: 0 },
        duration: 500,
        delay: stagger(80),
        ease: "outCubic",
      });
    };

    const io = new IntersectionObserver(
      (entries) => {
        // In view, or already scrolled past (a fast jump): either way it should not stay hidden.
        if (entries.some((e) => e.isIntersecting || e.boundingClientRect.bottom < 0)) {
          io.disconnect();
          play();
        }
      },
      { rootMargin: "0px 0px -15% 0px" },
    );
    io.observe(root);
    return () => {
      io.disconnect();
      anim?.pause();
    };
  }, []);

  return (
    <Tag ref={ref as React.Ref<never>} id={id} className={className}>
      {children}
    </Tag>
  );
}
