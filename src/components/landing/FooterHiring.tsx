"use client";

/**
 * The footer's one hiring line: "We're looking for co-founders." The word "co-founders" opens (hover, click, tap, or
 * once by itself the first time the footer comes into view): it splits into the open roles, side by side under a
 * hairline, each with its one line, what it needs as plain lines, the tools as one grey line, and a plain "Apply" link.
 * Editorial, text only. A button with aria-expanded / aria-controls; closes again on click, Escape or (if it was opened
 * by hovering) leaving it. Reduced motion: opens and closes instantly.
 */
import { useEffect, useId, useRef, useState } from "react";
import type { OpenPosition } from "@/lib/positions";
import { cx } from "@/components/ui";

const APPLY_TO = "team@storelah.com";

export function FooterHiring({ positions }: { positions: OpenPosition[] }) {
  const [open, setOpen] = useState(false);
  const pinned = useRef(false);
  const touched = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const panelId = useId();

  // Once, the first time the footer is on screen: open by itself for a few seconds, then close (unless the visitor
  // has taken over by then).
  useEffect(() => {
    const el = root.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let t1: ReturnType<typeof setTimeout> | undefined;
    let t2: ReturnType<typeof setTimeout> | undefined;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        t1 = setTimeout(() => {
          if (touched.current) return;
          setOpen(true);
          t2 = setTimeout(() => !touched.current && setOpen(false), 4200);
        }, 900);
      },
      { threshold: 0.6 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);

  if (!positions.length) return null;

  const take = () => (touched.current = true);
  const toggle = () => {
    take();
    pinned.current = !open;
    setOpen(!open);
  };

  return (
    <div
      ref={root}
      className="mx-auto w-full max-w-4xl"
      onMouseLeave={() => {
        if (touched.current && !pinned.current) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          take();
          pinned.current = false;
          setOpen(false);
        }
      }}
    >
      <p className="text-center text-[17px] font-medium tracking-[-0.01em] text-white/70 sm:text-xl">
        We&rsquo;re looking for{" "}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={toggle}
          onMouseEnter={(e) => {
            // Hovering opens, but only with a mouse; a tap goes through the click.
            if (!window.matchMedia("(hover: hover)").matches || e.buttons) return;
            take();
            setOpen(true);
          }}
          className="rounded-sm font-semibold text-white underline decoration-white/30 decoration-dotted underline-offset-[6px] transition-colors hover:decoration-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
        >
          co-founders
        </button>
        .
      </p>

      {/* The roles: two columns under a hairline, opening from the middle. */}
      <div
        id={panelId}
        role="region"
        aria-label="Open co-founder roles"
        className={cx(
          "grid transition-[grid-template-rows,opacity] duration-500 ease-out motion-reduce:transition-none",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
        inert={!open}
      >
        <div className="min-h-0 overflow-hidden">
          <div className={cx("mt-6 grid border-t border-white/12 sm:mt-8", positions.length > 1 && "sm:grid-cols-2")}>
            {positions.map((p, i) => (
              <section
                key={p.slug}
                className={cx(
                  "pt-5 text-left transition-[transform,opacity] duration-500 ease-out motion-reduce:transition-none sm:pt-6",
                  i > 0 && "max-sm:mt-5 max-sm:border-t max-sm:border-white/12 sm:border-l sm:border-white/12 sm:pl-8",
                  i === 0 && positions.length > 1 && "sm:pr-8",
                  open ? "translate-x-0 opacity-100" : i === 0 ? "translate-x-6 opacity-0" : "-translate-x-6 opacity-0",
                )}
                style={{ transitionDelay: open ? `${120 + i * 80}ms` : "0ms" }}
              >
                <h3 className="text-[1.5rem] font-bold leading-tight tracking-[-0.04em] text-white sm:text-[1.75rem]">{p.title}</h3>
                {p.summary && <p className="mt-1.5 text-pretty text-[14px] leading-relaxed text-white/55">{p.summary}</p>}
                {p.requirements.length > 0 && (
                  <ul className="mt-4 space-y-1 text-[14px] leading-snug text-white/85 sm:text-[15px]">
                    {p.requirements.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                )}
                {p.tools.length > 0 && <p className="mt-3 text-[13px] leading-relaxed text-white/40">{p.tools.join(", ")}</p>}
                <p className="mt-4 text-[13px] text-white/55">
                  Apply:{" "}
                  <a
                    href={`mailto:${APPLY_TO}?subject=${encodeURIComponent(`Co-founder — ${p.title}`)}`}
                    className="rounded-sm text-white underline decoration-white/30 underline-offset-4 hover:decoration-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    {APPLY_TO}
                  </a>
                </p>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
