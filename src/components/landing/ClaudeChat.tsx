"use client";

/**
 * "Then let Claude analyse it.": one exchange, straight on the page as an AI app's chat page shows it, with no window
 * around it, drawn in storelah's own look ("Claude" only as words). The question in a light bubble on the right; the
 * connector call as Claude shows one (storelah's mark, "Using storelah: Total or group entries ›", opening on a tap or
 * hover to what it read); the answer as plain text: one line, a bar chart by category (the largest in storelah blue,
 * the rest lighter, each named and valued, its share on hover and in its words for a screen reader), and the
 * takeaways, each led in bold; a reply box.
 * Played once, the first time it scrolls into view: the question rises in, Claude thinks, the call shows, then the
 * answer streams in word by word, pausing while the chart's bars grow. Without script or with reduced motion the
 * exchange is simply there.
 */
import { useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { reducedMotion } from "@/components/landing/reduced-motion";
import { CHAT, sharesOf, wordsOf } from "@/lib/landing";

const values = CHAT.categories.map((c) => c.value);
const total = values.reduce((a, b) => a + b, 0);
const shares = sharesOf(values);
const largest = Math.max(...values);
const money = (n: number) => `${CHAT.currency} ${n.toLocaleString("en-MY")}`;

function Words({ text }: { text: string }) {
  return wordsOf(text).map((w, i) => (
    <span key={i}>
      {w.space && " "}
      <span className="w">{w.bold ? <b>{w.word}</b> : w.word}</span>
    </span>
  ));
}

/** The connector call: what Claude read shows under it on a tap (kept open) or while hovered. */
function ToolStep() {
  const [open, setOpen] = useState(false);
  const pinned = useRef(false);
  const id = useId();
  return (
    <div className="tool-wrap" onMouseLeave={() => !pinned.current && setOpen(false)}>
      <span className="dots" data-c="dots" aria-hidden>
        <i />
        <i />
        <i />
      </span>
      <button
        type="button"
        className="tool"
        data-c="tool"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          const keep = !pinned.current;
          pinned.current = keep;
          setOpen(keep);
        }}
        onMouseEnter={() => window.matchMedia("(hover: hover)").matches && setOpen(true)}
      >
        {/* storelah's mark: the wordmark's sphere. */}
        <Image src="/brand/storelah-sphere.svg" alt="" width={20} height={20} className="sph" />
        <span>{CHAT.tool}</span>
        <svg className="chev" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m6 4 4 4-4 4" />
        </svg>
      </button>
      <div className={open ? "tool-detail open" : "tool-detail"} id={id}>
        <div>
          <p>{CHAT.detail}</p>
        </div>
      </div>
    </div>
  );
}

export function ClaudeChat() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const chat = root.current;
    if (!chat || reducedMotion()) return;
    const part = (c: string) => chat.querySelector<HTMLElement>(`[data-c="${c}"]`)!;
    const q = part("q");
    const tool = part("tool");
    const dots = part("dots");
    const chart = chat.querySelector<HTMLElement>("[data-chart]")!;
    const words = [...chat.querySelectorAll<HTMLElement>(".answer .w")];
    // The first word after the chart: the stream waits there while the bars grow.
    const chartAt = words.findIndex((w) => chart.compareDocumentPosition(w) & Node.DOCUMENT_POSITION_FOLLOWING);
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
    const appear = (n: HTMLElement, ms: number, from: string) =>
      n.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], { duration: ms, easing: "cubic-bezier(.33,1,.68,1)", fill: "forwards" });

    chat.classList.add("streaming");
    const play = () => {
      at(300, () => appear(q, 270, "translateY(8px)"));
      at(630, () => dots.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, fill: "forwards" }));
      at(1130, () => {
        dots.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, fill: "forwards" });
        appear(tool, 200, "translateY(6px)");
      });
      let i = 0;
      const next = () => {
        if (i === chartAt && !chart.classList.contains("on")) {
          chart.classList.add("on");
          at(700, next);
          return;
        }
        if (i < words.length) {
          words[i++].classList.add("on");
          at(23, next);
        }
      };
      at(1500, next);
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
    io.observe(chat);
    return () => {
      io.disconnect();
      timers.forEach(clearTimeout);
    };
  }, []);

  return (
    <div ref={root} className="chat" role="group" aria-label="A chat with Claude, reading from storelah">
      <div className="chat-body">
        <p className="msg-q" data-c="q">
          {CHAT.question}
        </p>
        <ToolStep />
        <div className="answer">
          <p>
            <Words text={CHAT.lead} />
          </p>
          <figure className="bars" data-chart aria-label={CHAT.chartLabel}>
            <figcaption>{CHAT.chartCaption}</figcaption>
            {CHAT.categories.map((c, k) => (
              <div key={c.name} className={c.value === largest ? "bar hi" : "bar"} style={{ "--k": k } as React.CSSProperties}>
                <span>{c.name}</span>
                <span className="bt">
                  <i style={{ width: `${((c.value / largest) * 100).toFixed(2)}%` }} data-tip={`${shares[k]}% of ${money(total)}`} />
                </span>
                <span className="bv">{c.value}</span>
                {/* The share the bar's hover shows, for a screen reader. */}
                <span className="sr-only">{`, ${shares[k]}% of ${money(total)}`}</span>
              </div>
            ))}
          </figure>
          <ul className="takes">
            {CHAT.takeaways.map((t) => (
              <li key={t}>
                <Words text={t} />
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="composer" aria-hidden>
        <span className="round plus">
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M10 4v12M4 10h12" />
          </svg>
        </span>
        <span className="ph">{CHAT.reply}</span>
        <span className="round send">
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 16V4M5 9l5-5 5 5" />
          </svg>
        </span>
      </div>
    </div>
  );
}
