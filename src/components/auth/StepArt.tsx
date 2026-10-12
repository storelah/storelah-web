"use client";

import { motion, useReducedMotion, type SVGMotionProps } from "motion/react";
import type { ReactNode } from "react";

const INK = "#0a0a0a";
const SOFT = "#a1a1aa";

/** Line drawings for the onboarding steps. Each stroke draws itself in, in order, when the step mounts. */
export function StepArt({ step }: { step: number }) {
  const reduce = useReducedMotion();

  // The n-th stroke of a drawing starts a little after the previous one.
  const draw = (n: number, soft = false): SVGMotionProps<SVGPathElement> => ({
    stroke: soft ? SOFT : INK,
    strokeWidth: soft ? 1.5 : 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    fill: "none",
    initial: reduce ? false : { pathLength: 0, opacity: 0 },
    animate: { pathLength: 1, opacity: 1 },
    transition: { pathLength: { duration: 0.8, delay: 0.1 + n * 0.12, ease: "easeInOut" }, opacity: { duration: 0.01, delay: 0.1 + n * 0.12 } },
  });

  const art: Record<number, ReactNode> = {
    // Pick a template, say how you use it: a prompt bar being written into.
    1: (
      <>
        <motion.path {...draw(0, true)} d="M38 44 H202 A18 18 0 0 1 202 80 H38 A18 18 0 0 1 38 44 Z" />
        <motion.path {...draw(1)} d="M40 62 c5 -8 9 8 14 0 s9 -8 14 0 s9 8 14 0 s9 -8 14 0 s9 8 14 0 s9 -8 14 0" />
        <motion.path {...draw(2)} d="M200 67 V57 M195 62 L200 57 L205 62" />
        <motion.line
          x1={130}
          y1={52}
          x2={130}
          y2={72}
          stroke={INK}
          strokeWidth={2}
          strokeLinecap="round"
          initial={{ opacity: 0 }}
          animate={reduce ? { opacity: 1 } : { opacity: [0, 1, 1, 0] }}
          transition={reduce ? undefined : { duration: 1, repeat: Infinity, delay: 1, times: [0, 0.1, 0.6, 0.7] }}
        />
      </>
    ),
    // Select your built app: three windows, one picked.
    2: (
      <>
        <motion.path {...draw(0, true)} d="M30 40 H78 A6 6 0 0 1 84 46 V78 A6 6 0 0 1 78 84 H30 A6 6 0 0 1 24 78 V46 A6 6 0 0 1 30 40 Z M24 50 H84" />
        <motion.path {...draw(1, true)} d="M162 40 H210 A6 6 0 0 1 216 46 V78 A6 6 0 0 1 210 84 H162 A6 6 0 0 1 156 78 V46 A6 6 0 0 1 162 40 Z M156 50 H216" />
        <motion.path {...draw(2)} d="M96 34 H144 A6 6 0 0 1 150 40 V80 A6 6 0 0 1 144 86 H96 A6 6 0 0 1 90 80 V40 A6 6 0 0 1 96 34 Z M90 45 H150" />
        <motion.path {...draw(3, true)} d="M100 56 H130 M100 64 H140 M100 72 H122" />
        <motion.path {...draw(4)} d="M146 90 L146 110 L151 105 L156 115 L160 113 L155 103 L162 103 Z" />
      </>
    ),
    // Speak to your app: a microphone with sound waves.
    3: (
      <>
        <motion.path {...draw(0)} d="M120 26 A12 12 0 0 1 132 38 V58 A12 12 0 0 1 108 58 V38 A12 12 0 0 1 120 26 Z" />
        <motion.path {...draw(1)} d="M100 56 A20 20 0 0 0 140 56 M120 76 V90 M110 90 H130" />
        {["M152 44 Q160 58 152 72", "M164 36 Q178 58 164 80", "M88 44 Q80 58 88 72", "M76 36 Q62 58 76 80"].map((d, i) => (
          <motion.path
            key={d}
            d={d}
            stroke={i % 2 ? SOFT : "#8b8b94"}
            strokeWidth={1.5}
            strokeLinecap="round"
            fill="none"
            initial={reduce ? false : { pathLength: 0, opacity: 0 }}
            animate={reduce ? { pathLength: 1, opacity: 1 } : { pathLength: 1, opacity: [0, 1, 0.35, 1] }}
            transition={{
              pathLength: { duration: 0.6, delay: 0.5 + (i % 2) * 0.15 },
              opacity: { duration: 1.6, delay: 0.5 + (i % 2) * 0.15, repeat: Infinity, repeatType: "reverse" },
            }}
          />
        ))}
      </>
    ),
    // Improve your app: a line that climbs, with a spark at the top.
    4: (
      <>
        <motion.path {...draw(0, true)} d="M36 96 H204 M36 72 H204 M36 48 H204" />
        <motion.path {...draw(1)} d="M44 88 L84 76 L116 82 L156 54 L188 42" />
        {[
          [44, 88],
          [84, 76],
          [116, 82],
          [156, 54],
          [188, 42],
        ].map(([cx, cy], i) => (
          <motion.circle
            key={cx}
            cx={cx}
            cy={cy}
            r={3.5}
            fill="#ffffff"
            stroke={INK}
            strokeWidth={2}
            initial={reduce ? false : { scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 400, damping: 18, delay: 0.5 + i * 0.12 }}
          />
        ))}
        <motion.path {...draw(6)} d="M204 14 Q206 24 216 26 Q206 28 204 38 Q202 28 192 26 Q202 24 204 14 Z" />
        <motion.path {...draw(7, true)} d="M182 14 Q183 18 187 19 Q183 20 182 24 Q181 20 177 19 Q181 18 182 14 Z" />
      </>
    ),
  };

  return (
    <div className="mb-6 flex h-36 items-center justify-center rounded-[var(--radius-lg)] bg-surface/70">
      <svg key={step} viewBox="0 0 240 120" className="h-28 w-auto" aria-hidden>
        {art[step]}
      </svg>
    </div>
  );
}
