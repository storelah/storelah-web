// The capture card's bar (src/features/capture/progress.ts, `poc.html` v70 cjRun): its pacing from the capture's real
// steps and the wave it rides.
import type { CaptureCard } from "@storelah/shared/capture/queue-core";

import {
  CREEP_AT,
  FINISH_MS,
  SNAP_MS,
  STAGE_MS,
  STAGES,
  TAIL_AT,
  WAVE_INSET,
  WAVE_MID,
  WAVE_SWING,
  checkpoints,
  forgetPace,
  nextPace,
  paceOf,
  pointAlong,
  progressAt,
  reachedAt,
  showsBar,
  stageProgress,
  startPace,
  waveLengths,
  wavePoints,
  type Pace,
} from "@/features/capture/progress";

const seg = 1 / STAGES;
const expected = [1_000, 2_000, 1_000];

describe("stageProgress", () => {
  it("rushes, then creeps up to 86% of its share by the stage's expected length (an ease-out)", () => {
    expect(stageProgress(0, 0, 1_000)).toBe(0);
    const quarter = stageProgress(0, 250, 1_000);
    const half = stageProgress(0, 500, 1_000);
    // Most of the way in the first half: a rush, not a crawl.
    expect(quarter).toBeGreaterThan(seg * CREEP_AT * 0.4);
    expect(half - quarter).toBeLessThan(quarter);
    expect(stageProgress(0, 1_000, 1_000)).toBeCloseTo(seg * CREEP_AT, 6);
  });

  it("keeps creeping past its expected length, never standing still and never reaching its checkpoint", () => {
    let last = stageProgress(1, 2_000, 2_000);
    for (const t of [2_100, 3_000, 6_000, 12_000, 60_000]) {
      const p = stageProgress(1, t, 2_000);
      expect(p).toBeGreaterThan(last);
      expect(p).toBeLessThan(2 * seg);
      last = p;
    }
    expect(stageProgress(1, 10_000_000, 2_000)).toBeCloseTo(seg + seg * TAIL_AT, 6);
  });

  it("opens the next stage from the last one's creep and snaps up to the checkpoint between them", () => {
    // At the moment the next stage begins it stands where the last one's creep left it,
    expect(stageProgress(1, 0, 2_000)).toBeCloseTo(stageProgress(0, 1_000, 1_000), 6);
    // and by the end of the snap it is past the checkpoint.
    expect(stageProgress(1, SNAP_MS, 2_000)).toBeGreaterThan(seg);
    expect(stageProgress(2, SNAP_MS, 1_000)).toBeGreaterThan(2 * seg);
  });
});

describe("pace", () => {
  it("never goes back: a later stage starts from where the bar stands, an earlier one changes nothing", () => {
    const a = startPace(0, 0, expected);
    // Stage 0 took far longer than expected: its creep is past 86% of its share.
    const b = nextPace(a, 1, 30_000);
    expect(b.floor).toBeGreaterThan(seg * CREEP_AT);
    for (const t of [0, 10, 50, 100, SNAP_MS]) expect(progressAt(b, 30_000 + t, false)).toBeGreaterThanOrEqual(b.floor);
    expect(nextPace(b, 0, 31_000)).toBe(b);
    expect(nextPace(b, 1, 31_000)).toBe(b);
  });

  it("moves on every frame through a capture's stages, faster or slower than expected", () => {
    let pace: Pace = startPace(0, 0, expected);
    let last = -1;
    const steps: [number, 0 | 1 | 2 | 3][] = [
      [300, 1],
      [5_000, 2],
      [5_400, 3],
    ];
    for (let t = 0; t <= 5_400 + FINISH_MS; t += 16) {
      const next = steps.find(([at]) => at <= t && at > t - 16);
      if (next) pace = nextPace(pace, next[1], next[0]);
      const p = progressAt(pace, t, false);
      expect(p).toBeGreaterThanOrEqual(last);
      if (t > 0 && t < 5_400) expect(p).toBeGreaterThan(last);
      last = p;
    }
    expect(last).toBe(1);
  });

  it("runs to the end once saved, over FINISH_MS, or at once under Reduce Motion", () => {
    const working = startPace(2, 0, expected);
    const saved = nextPace(working, 3, 500);
    expect(saved.floor).toBeCloseTo(progressAt(working, 500, false), 6);
    expect(progressAt(saved, 500, false)).toBeCloseTo(saved.floor, 6);
    expect(progressAt(saved, 500 + FINISH_MS / 2, false)).toBeLessThan(1);
    expect(progressAt(saved, 500 + FINISH_MS, false)).toBe(1);
    expect(progressAt(saved, 500, true)).toBe(1);
    // Seen only once it was saved (a late card): full.
    expect(progressAt(startPace(3, 0, expected), 0, false)).toBe(1);
  });

  it("is kept by the card's key, so a card drawn again carries on where it was", () => {
    const card = { key: "c1", kind: "voice", state: "thinking", stage: "understanding" } as CaptureCard;
    const first = paceOf(card, 1_000);
    expect(first).toMatchObject({ stage: 1, start: 1_000, expected: STAGE_MS.voice });
    expect(paceOf(card, 2_000)).toBe(first);
    const routed = paceOf({ ...card, stage: "routed" }, 2_500);
    expect(routed).toMatchObject({ stage: 2, start: 2_500 });
    expect(paceOf({ ...card, stage: "routed" }, 3_000)).toBe(routed);
    forgetPace("c1");
    expect(paceOf(card, 4_000)).toMatchObject({ stage: 1, start: 4_000 });
    forgetPace("c1");
  });

  it("counts the checkpoints reached", () => {
    expect(reachedAt(0)).toBe(0);
    expect(reachedAt(seg - 0.001)).toBe(0);
    expect(reachedAt(seg)).toBe(1);
    expect(reachedAt(2 * seg + 0.01)).toBe(2);
    expect(reachedAt(1)).toBe(3);
  });

  it("shows the bar while on its way and once saved, not while waiting to be sent or once ended unsaved", () => {
    expect(showsBar({ state: "sending" })).toBe(true);
    expect(showsBar({ state: "thinking" })).toBe(true);
    expect(showsBar({ state: "filed" })).toBe(true);
    expect(showsBar({ state: "sending", waiting: "offline" })).toBe(false);
    expect(showsBar({ state: "failed" })).toBe(false);
  });
});

describe("the wave", () => {
  const points = wavePoints(320);
  const lengths = waveLengths(points);

  it("runs across the card inside its round caps, two swells about 6 pt either way", () => {
    expect(points[0]).toEqual({ x: WAVE_INSET, y: WAVE_MID });
    expect(points.at(-1)?.x).toBeCloseTo(320 - WAVE_INSET, 6);
    const ys = points.map((p) => p.y);
    expect(Math.max(...ys)).toBeCloseTo(WAVE_MID + WAVE_SWING, 6);
    expect(Math.min(...ys)).toBeCloseTo(WAVE_MID - WAVE_SWING, 6);
    // Two swells: two crests above the middle line.
    const crests = ys.filter((y, i) => i > 0 && i < ys.length - 1 && y > ys[i - 1] && y >= ys[i + 1]).length;
    expect(crests).toBe(2);
  });

  it("puts a checkpoint at the end of each stage's share of its length, the last at its end", () => {
    const nodes = checkpoints(points, lengths);
    expect(nodes).toHaveLength(STAGES);
    expect(nodes[STAGES - 1].x).toBeCloseTo(320 - WAVE_INSET, 6);
    // Each one is on the wave, and as far along it as its share.
    const total = lengths.at(-1)!;
    nodes.forEach((node, i) => {
      const along = pointAlong(points, lengths, (i + 1) / STAGES);
      expect(node).toEqual(along);
      expect(total).toBeGreaterThan(0);
    });
    expect(pointAlong(points, lengths, 0)).toEqual(points[0]);
    expect(pointAlong(points, lengths, 2)).toEqual(points.at(-1));
  });
});
