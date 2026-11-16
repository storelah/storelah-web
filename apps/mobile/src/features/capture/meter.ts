// The voice level while recording, as the dock draws it: the recorder's metering, `clamp((dB + 60) / 60)`
// (recorder-config.ts `meterLevel`), read every METER_MS. Two shared values carry it to the UI thread, so nothing
// re-renders while someone speaks:
//
//  - `levels`: the last WAVE_BARS readings, oldest first (the waveforms: over the veil, in Home's listening card and in
//    the held mic's drawer, newest at the right);
//  - `shift`: 0 → 1 over one METER_MS after each reading, so a waveform scrolls by a bar's width between readings
//    instead of stepping (held at 1, its resting place, under Reduce Motion).
//
// The geometry the Skia layers draw is here too, as plain worklets, so it is tested without a canvas.
import { useEffect } from "react";
import { Easing, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";

import { METER_MS } from "./recorder-config";

/** Bars in the waveform: at METER_MS a reading, about 2.4 s of voice. */
export const WAVE_BARS = 48;
/** The space between a waveform's bars (each draws its own box). */
export const WAVE_GAP = 3;
/** The shortest bar, so silence still reads as a row of dots. */
const WAVE_MIN_H = 3;

export type LevelSource = { onLevel?: (cb: (level: number) => void) => () => void };

export type VoiceMeter = {
  levels: SharedValue<number[]>;
  shift: SharedValue<number>;
};

export const SILENCE: readonly number[] = Object.freeze(Array.from({ length: WAVE_BARS }, () => 0));

/** The window after a new reading: the oldest drops off the left, the new one joins at the right. */
export function pushLevel(levels: readonly number[], level: number): number[] {
  const next = levels.length >= WAVE_BARS ? levels.slice(levels.length - WAVE_BARS + 1) : levels.slice();
  next.push(Math.min(1, Math.max(0, Number.isFinite(level) ? level : 0)));
  while (next.length < WAVE_BARS) next.unshift(0);
  return next;
}

export type WaveBar = { x: number; y: number; width: number; height: number; alpha: number };

/**
 * The waveform's bars for `levels` (oldest first), `shift` (0..1) of the way to the next reading: each bar steps left
 * by `shift` of a slot, and the newest slides in from the right edge. Height follows the level (at least WAVE_MIN_H,
 * centred); so does the ink, from a quarter to full (web: `globalAlpha = 0.25 + l × 0.75`). `gap` is the space between
 * bars (Home's listening card draws thinner bars further apart), WAVE_GAP when left out.
 *
 * No default parameter values in worklets: Reanimated copies only the names used in the body onto the UI thread, so a
 * module constant named in a default (`gap = WAVE_GAP`) is missing there and throws "Property 'WAVE_GAP' doesn't exist".
 */
export function waveBars(
  levels: readonly number[],
  shift: number,
  width: number,
  height: number,
  gap?: number,
): WaveBar[] {
  "worklet";
  const space = gap ?? WAVE_GAP;
  const bar = (width - space * (WAVE_BARS - 1)) / WAVE_BARS;
  const slot = bar + space;
  const offset = Math.min(1, Math.max(0, shift)) * slot;
  const out: WaveBar[] = [];
  const n = levels.length;
  for (let i = 0; i < WAVE_BARS; i++) {
    const l = levels[n - WAVE_BARS + i] ?? 0;
    const h = Math.max(WAVE_MIN_H, l * height);
    // At shift 0 the newest bar waits just past the right edge; at 1 every bar has moved one slot left into place.
    const x = (i + 1) * slot - offset;
    if (x + bar <= 0 || x >= width) continue;
    out.push({ x, y: (height - h) / 2, width: bar, height: h, alpha: 0.25 + l * 0.75 });
  }
  return out;
}

/**
 * The live level from `source` while `active`: subscribed on start, and back to silence the moment it ends (the
 * waveform empties for the next recording). `reduced`: the waveform steps instead of scrolling.
 */
export function useVoiceMeter(source: LevelSource | null, active: boolean, reduced: boolean): VoiceMeter {
  const levels = useSharedValue<number[]>(SILENCE as number[]);
  const shift = useSharedValue(1);

  useEffect(() => {
    if (!active || !source?.onLevel) return;
    const off = source.onLevel((l) => {
      levels.set(pushLevel(levels.get(), l));
      if (reduced) return;
      shift.set(0);
      shift.set(withTiming(1, { duration: METER_MS, easing: Easing.linear }));
    });
    return () => {
      off();
      levels.set(SILENCE as number[]);
      shift.set(1);
    };
  }, [active, source, reduced, levels, shift]);

  return { levels, shift };
}
