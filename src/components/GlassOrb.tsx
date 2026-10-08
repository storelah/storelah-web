"use client";

/**
 * The record button's face: a luminous blue glass orb with four white voice bars, drawn as one inline SVG so every
 * browser renders the same pixels (no backdrop sampling, no WebGL). Layers, bottom to top:
 *  - a bright blue body, lighter toward the bottom left;
 *  - two bands of cyan light sweeping diagonally through the glass (CSS transform on SVG groups; slow at rest,
 *    faster while live);
 *  - the glass: a glow along the inside of the rim, a short refracted crescent inside the bottom-left rim, a soft top
 *    highlight and a bright cyan rim (with an outer glow in globals.css);
 *  - the voice bars, glowing white, which follow the microphone level while recording.
 * The orb is a fixed brand blue on the white page, the same on every app colour.
 */
import { useId } from "react";
import { motion, useTransform, type MotionValue } from "motion/react";
import { cx } from "@/components/ui";

/** A smooth periodic wave (period 100 user units) from x = -100 to 300, filled down past the orb's bottom. */
function wave(base: number, amp: number) {
  let d = `M-100 ${base} C-83.3 ${base - amp} -66.7 ${base - amp} -50 ${base}`;
  for (let x = -50; x < 300; x += 50) d += ` S${x + 33.3} ${base + (((x + 50) / 50) % 2 ? -amp : amp)} ${x + 50} ${base}`;
  return `${d} V140 H-100 Z`;
}
const WAVE_A = wave(60, 7);
const WAVE_B = wave(70, 6);

/** The voice bars: x of the left edge, height, and vertical centre, in the 100-unit box. */
const BARS = [
  { x: 28.5, h: 18, cy: 50 },
  { x: 39.5, h: 30, cy: 48 },
  { x: 50.5, h: 42, cy: 53 },
  { x: 61.5, h: 24, cy: 50 },
];
/** How much each bar stretches at full voice. */
const REACH = [0.55, 0.4, 0.25, 0.5];
const BAR_W = 8;

/**
 * `level`: the button's voice pulse (1 at silence, up to ~1.07 at full voice, CaptureDock's `pulse`).
 * `live`: recording; the liquid moves faster.
 */
export function GlassOrb({ level, live, className }: { level: MotionValue<number>; live?: boolean; className?: string }) {
  const raw = useId();
  const id = (name: string) => `orb-${raw.replace(/[^a-zA-Z0-9_-]/g, "")}-${name}`;
  const voice = useTransform(level, (p) => Math.min(1, Math.max(0, (p - 1) / 0.07)));

  return (
    <span className={cx("glass-orb block rounded-full", live && "glass-orb-live", className)}>
      <svg viewBox="0 0 100 100" className="block h-full w-full" aria-hidden>
        <defs>
          <clipPath id={id("clip")}>
            <circle cx="50" cy="50" r="49" />
          </clipPath>
          <linearGradient id={id("body")} x1="0.8" y1="0" x2="0.2" y2="1">
            <stop offset="0" stopColor="#3f74ec" />
            <stop offset="1" stopColor="#4f93f2" />
          </linearGradient>
          <linearGradient id={id("liquid-a")} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#5aa2f6" />
            <stop offset="1" stopColor="#6cc0fb" />
          </linearGradient>
          <linearGradient id={id("liquid-b")} x1="1" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#8fe0ff" />
            <stop offset="1" stopColor="#7ad2ff" />
          </linearGradient>
          {/* Light gathers in the thick glass at the edge: the body glows toward the rim. */}
          <radialGradient id={id("edge")} cx="50" cy="50" r="50" gradientUnits="userSpaceOnUse">
            <stop offset="0.74" stopColor="#bfeaff" stopOpacity="0" />
            <stop offset="1" stopColor="#bfeaff" stopOpacity="0.6" />
          </radialGradient>
          <radialGradient id={id("shine")} cx="50" cy="18" r="40" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={id("rim")} x1="0.15" y1="0" x2="0.85" y2="1">
            <stop offset="0" stopColor="#e6f8ff" stopOpacity="0.95" />
            <stop offset="0.5" stopColor="#8fdcff" stopOpacity="0.7" />
            <stop offset="1" stopColor="#c8f0ff" stopOpacity="0.95" />
          </linearGradient>
          <filter id={id("soft")} x="-10%" y="-10%" width="120%" height="120%">
            <feGaussianBlur stdDeviation="0.7" />
          </filter>
          {/* A white glow around the bars, as light through the glass. */}
          <filter id={id("glow")} x="-60%" y="-30%" width="220%" height="160%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="2.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <g clipPath={`url(#${id("clip")})`}>
          <rect width="100" height="100" fill={`url(#${id("body")})`} />
          {/* Light sweeping through the glass on a diagonal; each band drifts on its own clock. */}
          <g transform="rotate(24 50 50)">
            <g className="glass-orb-drift-b">
              <path d={WAVE_B} fill={`url(#${id("liquid-b")})`} opacity="0.75" />
            </g>
            <g className="glass-orb-drift-a">
              <path d={WAVE_A} fill={`url(#${id("liquid-a")})`} opacity="0.7" />
            </g>
          </g>
          <rect width="100" height="100" fill={`url(#${id("edge")})`} />
          {/* Light bent through the ball gathers in a short bright crescent just inside the rim, at the bottom left. */}
          <path d="M12.1 65.7 A41 41 0 0 0 34.3 87.9" fill="none" stroke="#e2f7ff" strokeOpacity="0.7" strokeWidth="2.6" strokeLinecap="round" filter={`url(#${id("soft")})`} />
          <ellipse cx="50" cy="20" rx="34" ry="16" fill={`url(#${id("shine")})`} />
        </g>
        <circle cx="50" cy="50" r="48.2" fill="none" stroke={`url(#${id("rim")})`} strokeWidth="1.8" />
        <circle cx="50" cy="50" r="46.2" fill="none" stroke="#fff" strokeOpacity="0.18" strokeWidth="1" />

        <g filter={`url(#${id("glow")})`}>
          {BARS.map((b, i) => (
            <Bar key={b.x} {...b} voice={voice} reach={REACH[i]} />
          ))}
        </g>
      </svg>
    </span>
  );
}

function Bar({ x, h, cy, voice, reach }: { x: number; h: number; cy: number; voice: MotionValue<number>; reach: number }) {
  const scaleY = useTransform(voice, (v) => 1 + v * reach);
  return (
    <motion.rect
      x={x}
      y={cy - h / 2}
      width={BAR_W}
      height={h}
      rx={BAR_W / 2}
      fill="#fff"
      fillOpacity="0.97"
      style={{ scaleY, transformBox: "fill-box", transformOrigin: "center" }}
    />
  );
}
