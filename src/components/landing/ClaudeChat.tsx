"use client";

/**
 * "Then let Claude analyse it.": a plain chat window, labelled Claude, with one exchange about the week the
 * Appointments table in "You just speak." holds (SpeakSequence.tsx: car service Mon 2 Nov 9:00 AM, the call with Mei
 * Ling Tue 3 Nov 8:30 PM, the school meeting Thu 5 Nov 4:00 PM, the dentist Fri 6 Nov 3:00 PM, nothing on Wednesday).
 * Change the answer with those rows. Played once, the first time the window scrolls into view (anime.js): the question
 * rises in, three dots pulse a moment, then the answer and where it came from. Without script or with reduced motion
 * the exchange is simply there (marketing.css shows `[data-chat]`).
 */
import { useEffect, useRef } from "react";
import { createTimeline } from "animejs";

const QUESTION = "What does my next week look like?";
const ANSWER =
  "Busy Monday to Friday. Car service Mon 9 am, a call with Mei Ling Tue evening, school meeting Thu 4 pm, dentist Fri 3 pm. Thursday and Friday afternoons are both taken, so keep Wednesday free.";
const SOURCE = "from storelah · Appointments";

export function ClaudeChat() {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const q = (s: string) => root.querySelector<HTMLElement>(`[data-chat="${s}"]`)!;
    const dots = root.querySelector<HTMLElement>("[data-part='dots']")!;

    const tl = createTimeline({ autoplay: false, defaults: { ease: "outCubic" } });
    tl.add(q("question"), { opacity: [0, 1], y: [10, 0], duration: 400 }, 450)
      .add(dots, { opacity: [0, 1], duration: 200 }, 950)
      .add(dots, { opacity: 0, duration: 200 }, 1750)
      .add(q("answer"), { opacity: [0, 1], y: [8, 0], duration: 450 }, 1850)
      .add(q("source"), { opacity: [0, 1], duration: 350 }, 2200);

    const io = new IntersectionObserver(
      (entries) => {
        // In view, or already scrolled past (a fast jump): either way it should not stay hidden.
        if (entries.some((e) => e.isIntersecting || e.boundingClientRect.bottom < 0)) {
          io.disconnect();
          tl.play();
        }
      },
      { rootMargin: "0px 0px -15% 0px" },
    );
    io.observe(root);
    return () => {
      io.disconnect();
      tl.pause();
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className="mx-auto w-[min(36rem,100%)] overflow-hidden rounded-[18px] border border-[#e6e6e9] bg-white text-left shadow-[0_24px_60px_-34px_rgb(10_10_10/0.28)]"
    >
      <p className="border-b border-[#ececee] px-4 py-3 text-[14px] font-medium text-ink sm:px-5 sm:py-3.5 sm:text-[15px]">Claude</p>
      <div className="px-4 pb-5 pt-4 sm:px-5 sm:pb-6 sm:pt-5">
        <p
          data-chat="question"
          className="ml-auto w-fit max-w-[85%] rounded-[20px] rounded-br-md bg-[#0a0a0a] px-4 py-2.5 text-[15px] leading-[22px] text-white sm:text-[16px] sm:leading-6"
        >
          {QUESTION}
        </p>
        <div className="relative mt-4">
          {/* Claude at work, in the answer's place, while it plays. */}
          <span data-part="dots" aria-hidden className="absolute left-0 top-0 flex h-11 items-center gap-1 rounded-[20px] rounded-bl-md bg-[#f6f6f7] px-4 opacity-0">
            <span className="chat-dot" />
            <span className="chat-dot" />
            <span className="chat-dot" />
          </span>
          <p
            data-chat="answer"
            className="max-w-[92%] rounded-[20px] rounded-bl-md bg-[#f6f6f7] px-4 py-3 text-[15px] leading-[22px] text-ink sm:text-[16px] sm:leading-6"
          >
            {ANSWER}
          </p>
          <p data-chat="source" className="mt-2 w-fit rounded-full bg-[#eef2ff] px-2.5 py-0.5 text-[12px] font-semibold text-brand">
            {SOURCE}
          </p>
        </div>
      </div>
    </div>
  );
}
