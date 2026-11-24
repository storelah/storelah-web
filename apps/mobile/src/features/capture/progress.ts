// The capture card's bar (`poc.html` v70 cjCreate, cjRun, cjFinish): the pure half. Where the bar stands at a moment,
// from the capture's real steps (CARD_STAGES: Sending, Understanding, Saving; cardStage in capture-stage.ts) and when
// each began, and the wave it rides. The drawing is CaptureProgress.tsx.
//
// Pacing: each stage takes a third of the bar. It rushes, then creeps up to CREEP_AT of its share (an ease-out over the
// stage's expected length); past that length it keeps creeping toward TAIL_AT, slower and slower, so the bar never stands
// still and never reaches a checkpoint the server has not. The next stage opens with a snap (SNAP_MS) to the checkpoint
// between them, and the bar never goes back. Saved, it runs to the end in FINISH_MS (at once under Reduce Motion).
//
// Every reading is a pure function of the clock, so a card drawn again (the stack steps aside while recording) carries
// on where it was instead of starting over: `Pace` is kept by card (pace), not by mount. The readings are worklets, run
// every frame on the UI thread.
import { CARD_STAGES, cardStage, type CardStage } from "@storelah/shared/capture/capture-stage";

import type { CaptureCard } from "./queue";

/** The bar's stages: one checkpoint closes each. */
export const STAGES = CARD_STAGES.length;
/** A stage rushes, then creeps up to this share of its part of the bar. */
export const CREEP_AT = 0.86;
/** Past its expected length a stage keeps creeping toward this share, never reaching its checkpoint. */
export const TAIL_AT = 0.97;
/** How slowly that last creep closes in (its time constant, ms). */
export const TAIL_MS = 4_000;
/** The snap to the checkpoint as the next stage begins (ms). */
export const SNAP_MS = 220;
/** Saved: the bar runs to the end in this long (ms). */
export const FINISH_MS = 280;
/** The rush's ease-out: fast at first, settling as it nears CREEP_AT. */
const RUSH_POWER = 2.4;

/**
 * How long each stage is expected to take (ms), by what was captured: a recording is sent and heard (speech-to-text) as
 * well as understood, so its first two stages run longer (capture-pipeline.md "Expected latency": about 2.7 s from
 * the audio arriving to the save, for a voice capture; 1.7 s for a typed one). Saving is the extraction and the write.
 */
export const STAGE_MS = { voice: [900, 2_000, 1_200], text: [400, 1_000, 1_000] } as const;

/** Where a card's bar is: the stage under way, when it began, and the least it shows (where it stood then). */
export type Pace = {
  /** The stage under way (an index of CARD_STAGES), or STAGES once saved: the run to the end. */
  stage: number;
  /** When that stage began (ms, Date.now()). */
  start: number;
  /** The bar's place when it began: it never shows less. */
  floor: number;
  /** Each stage's expected length (STAGE_MS). */
  expected: readonly number[];
};

/** The bar's place `since` ms into `stage`, the stage `expected` to take that long: the rush, the creep and the snap. */
export function stageProgress(stage: number, since: number, expected: number): number {
  "worklet";
  const seg = 1 / STAGES;
  const t = Math.max(0, since);
  const length = Math.max(1, expected);
  const u = Math.min(1, t / length);
  const share =
    t <= length
      ? CREEP_AT * (1 - Math.pow(1 - u, RUSH_POWER))
      : CREEP_AT + (TAIL_AT - CREEP_AT) * (1 - Math.exp(-(t - length) / TAIL_MS));
  let p = stage * seg + seg * share;
  // The checkpoint just reached: the bar snaps up to it from where the last stage's creep left it.
  if (stage > 0) p -= seg * (1 - CREEP_AT) * Math.pow(1 - Math.min(1, t / SNAP_MS), 3);
  return p;
}

/** The bar's place at `now` (0..1). Saved, it runs from where it stood to the end; `reduced`, at once. */
export function progressAt(pace: Pace, now: number, reduced: boolean): number {
  "worklet";
  if (pace.stage >= STAGES) {
    if (reduced) return 1;
    const u = Math.min(1, Math.max(0, (now - pace.start) / FINISH_MS));
    return pace.floor + (1 - pace.floor) * (1 - Math.pow(1 - u, 3));
  }
  const expected = pace.expected[pace.stage] ?? 1_000;
  return Math.min(1, Math.max(pace.floor, stageProgress(pace.stage, now - pace.start, expected)));
}

/** A new card's pace: from the stage it is first seen on (already saved: the bar is full). */
export function startPace(stage: CardStage, now: number, expected: readonly number[]): Pace {
  return { stage, start: now, floor: stage >= STAGES ? 1 : 0, expected };
}

/** The pace once the card is on `stage`: a later stage begins now, from where the bar stands; it never goes back. */
export function nextPace(pace: Pace, stage: CardStage, now: number): Pace {
  if (stage <= pace.stage) return pace;
  return { ...pace, stage, start: now, floor: progressAt(pace, now, false) };
}

/** How many checkpoints the bar has reached at `p`. */
export function reachedAt(p: number): number {
  "worklet";
  return Math.min(STAGES, Math.floor(p * STAGES + 1e-6));
}

/** The card's bar shows while it is on its way and once saved; one waiting to be sent or ended unsaved says why instead. */
export function showsBar(card: Pick<CaptureCard, "state" | "waiting">): boolean {
  if (card.state === "failed") return false;
  return !(card.state === "sending" && card.waiting);
}

const paces = new Map<string, Pace>();

/**
 * The card's pace at `now`, kept by its key across mounts: started on the stage it is first seen on, moved on as its
 * steps come in. Forgotten with `forgetPace` once the card is dismissed.
 */
export function paceOf(card: Pick<CaptureCard, "key" | "kind" | "state" | "stage">, now: number): Pace {
  const stage = cardStage(card);
  const was = paces.get(card.key);
  const pace = was ? nextPace(was, stage, now) : startPace(stage, now, STAGE_MS[card.kind]);
  if (pace !== was) paces.set(card.key, pace);
  return pace;
}

export function forgetPace(key: string): void {
  paces.delete(key);
}

/** When the card of `key` was first seen saved (its bar's run to the end began), or null when it has not been. */
export function savedAt(key: string): number | null {
  const pace = paces.get(key);
  return pace && pace.stage >= STAGES ? pace.start : null;
}

// ---- The wave the bar rides (`poc.html` cjCreate): two swells across the card, about 6 pt either way ----

/**
 * The bar's box: its height, the line it swings about, how far it swings, and its ends' inset: half the 10 pt stroke, so
 * its round caps reach the card's 16 pt edges (`cjCreate`: 5 to W - 5), where the percentage and the last word end.
 */
export const WAVE_BOX = 40;
export const WAVE_MID = 20;
export const WAVE_SWING = 6;
export const WAVE_SWELLS = 2;
export const WAVE_INSET = 5;
/** Straight pieces the wave is drawn with. */
export const WAVE_STEPS = 72;

export type Point = { x: number; y: number };

/** The wave's points across `width`, left to right. */
export function wavePoints(width: number): Point[] {
  const span = Math.max(0, width - WAVE_INSET * 2);
  return Array.from({ length: WAVE_STEPS + 1 }, (_, k) => ({
    x: WAVE_INSET + (span * k) / WAVE_STEPS,
    y: WAVE_MID + WAVE_SWING * Math.sin((k / WAVE_STEPS) * Math.PI * 2 * WAVE_SWELLS),
  }));
}

/** How far along the wave each point is (pt), from its start. */
export function waveLengths(points: readonly Point[]): number[] {
  const out = [0];
  for (let i = 1; i < points.length; i++) {
    out.push(out[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  return out;
}

/** The point `frac` (0..1) of the way along the wave, by its length: where the bar's end and its checkpoints sit. */
export function pointAlong(points: readonly Point[], lengths: readonly number[], frac: number): Point {
  "worklet";
  const n = points.length;
  if (n === 0) return { x: 0, y: WAVE_MID };
  const total = lengths[n - 1] ?? 0;
  const at = Math.min(1, Math.max(0, frac)) * total;
  let i = 1;
  while (i < n - 1 && lengths[i] < at) i++;
  const a = points[i - 1] ?? points[0];
  const b = points[i] ?? a;
  const from = lengths[i - 1] ?? 0;
  const piece = (lengths[i] ?? from) - from;
  const f = piece > 0 ? (at - from) / piece : 0;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
}

/** The wave as an SVG path (Skia draws it, trimmed to the bar's place). */
export function wavePath(points: readonly Point[]): string {
  return points.map((p, k) => `${k ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ");
}

/** Each checkpoint's centre: the end of its stage's share of the wave. */
export function checkpoints(points: readonly Point[], lengths: readonly number[]): Point[] {
  return CARD_STAGES.map((_, i) => pointAlong(points, lengths, (i + 1) / STAGES));
}
