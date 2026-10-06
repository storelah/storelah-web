/**
 * The latency distribution chart's arithmetic, kept apart from the markup so it can be tested: shares per bucket, the
 * cumulative share, labels for the bucket ranges and edges, the y scale, marker positions and their label lanes, and
 * which distribution the dashboard's `?lat=` selector picks.
 *
 * The x axis is one equal-width slot per histogram bucket (src/lib/usage/latency.ts). The buckets are log-spaced and
 * of unequal width (100 ms wide at first, 5 s wide at the end), so a column's height is the share of requests whose
 * latency fell in that RANGE, not a density per ms; the slots are labelled at their edges so the ranges read plainly.
 * Positions inside a slot are linear in ms, as the percentile estimate interpolates, so a p50 / p95 marker sits where
 * the cumulative line crosses 50 % / 95 %.
 */
import type { LatencyFigures, LatencyOverview, StepLatencyRow } from "@/lib/usage/costs";
import { bucketEdgesMs, HIST_SIZE, LATENCY_BOUNDS, slotPosition } from "@/lib/usage/latency";

/** A bucket edge on the axis: "0", "100 ms", "750 ms", "1 s", "1.5 s", "10 s". */
export function edgeLabel(edgeMs: number): string {
  if (edgeMs === 0) return "0";
  return edgeMs < 1000 ? `${edgeMs} ms` : `${edgeMs / 1000} s`;
}

/** A bucket's range: "≤ 100 ms", "100–200 ms", "750 ms–1 s", "1–1.5 s", "> 10 s". */
export function bucketLabel(i: number): string {
  if (i <= 0) return `≤ ${edgeLabel(LATENCY_BOUNDS[0])}`;
  if (i >= LATENCY_BOUNDS.length) return `> ${edgeLabel(LATENCY_BOUNDS[LATENCY_BOUNDS.length - 1])}`;
  const lo = bucketEdgesMs[i];
  const hi = LATENCY_BOUNDS[i];
  if (lo < 1000 && hi < 1000) return `${lo}–${hi} ms`;
  if (lo >= 1000) return `${lo / 1000}–${hi / 1000} s`;
  return `${edgeLabel(lo)}–${edgeLabel(hi)}`;
}

const positive = (c: number | undefined) => (c != null && Number.isFinite(c) && c > 0 ? c : 0);

/** The share (0..1) of the samples in each bucket; all zeros when the histogram is empty. */
export function shares(hist: readonly number[]): number[] {
  const counts = Array.from({ length: HIST_SIZE }, (_, i) => positive(hist[i]));
  const total = counts.reduce((a, b) => a + b, 0);
  return counts.map((c) => (total > 0 ? c / total : 0));
}

/** The share (0..1) of the samples finished by each bucket's upper edge; the last is 1 unless the histogram is empty. */
export function cumulativeShares(hist: readonly number[]): number[] {
  let run = 0;
  return shares(hist).map((s) => (run = Math.min(1, run + s)));
}

/** The top of the y axis: the smallest clean share at or above the largest column. */
export function niceShareMax(maxShare: number): number {
  for (const step of [0.05, 0.1, 0.2, 0.25, 0.4, 0.5, 0.6, 0.8]) if (maxShare <= step + 1e-9) return step;
  return 1;
}

export type MarkerKey = "p50" | "avg" | "p95";

export type DistributionGeometry = {
  /** Timed samples in the histogram. */
  total: number;
  /** Top of the y axis (a share, 0..1); columns' heights are relative to it. */
  yMax: number;
  /** Gridlines: the share and its height in % of the plot. */
  yTicks: { share: number; y: number }[];
  /** One per bucket. `x` is the slot's left edge and `width` its width, in % of the plot; `height` in % of the plot. */
  bars: { i: number; label: string; count: number; share: number; cumulative: number; x: number; width: number; height: number }[];
  /** Labelled edges of the slots: `x` in % of the plot. */
  edges: { ms: number; label: string; x: number }[];
  /** avg / p50 / p95 at their position (x in % of the plot), each in a label lane (0 = nearest the plot) so labels never overlap. */
  markers: { key: MarkerKey; ms: number; x: number; lane: number }[];
  /** The cumulative line: x in % of the plot, y the share finished (0..1). Starts at (0, 0); reaches 1 at the slowest sample. */
  cumulative: { x: number; y: number }[];
};

type Figures = Pick<LatencyFigures, "hist" | "avgMs" | "p50Ms" | "p95Ms" | "maxMs">;

/**
 * Everything the chart draws, in % of the plot area so the markup can be fluid. `yMax` forces a shared y scale (small
 * multiples); `minLabelGap` is how close (in % of the width) two marker labels may sit in one lane.
 */
export function distributionGeometry(f: Figures, opts: { yMax?: number; minLabelGap?: number } = {}): DistributionGeometry {
  const counts = Array.from({ length: HIST_SIZE }, (_, i) => positive(f.hist[i]));
  const total = counts.reduce((a, b) => a + b, 0);
  const share = shares(counts);
  const cum = cumulativeShares(counts);
  const yMax = opts.yMax && opts.yMax > 0 ? opts.yMax : niceShareMax(Math.max(0, ...share));
  const slot = 100 / HIST_SIZE;
  const toX = (pos: number) => Math.min(100, Math.max(0, pos * slot));

  const bars = counts.map((count, i) => ({
    i,
    label: bucketLabel(i),
    count,
    share: share[i],
    cumulative: cum[i],
    x: i * slot,
    width: slot,
    height: Math.min(100, (share[i] / yMax) * 100),
  }));

  const yTicks = [0, yMax / 2, yMax].map((s) => ({ share: s, y: (s / yMax) * 100 }));
  const edges = bucketEdgesMs.map((e, i) => ({ ms: e, label: edgeLabel(e), x: i * slot }));

  const maxMs = f.maxMs ?? null;
  const raw: { key: MarkerKey; ms: number | null }[] = [
    { key: "p50", ms: f.p50Ms },
    { key: "avg", ms: f.avgMs },
    { key: "p95", ms: f.p95Ms },
  ];
  const gap = opts.minLabelGap ?? 10;
  const laneEnds: number[] = [];
  const markers = raw
    .filter((m): m is { key: MarkerKey; ms: number } => total > 0 && m.ms != null && Number.isFinite(m.ms))
    .map((m) => ({ key: m.key, ms: m.ms, x: toX(slotPosition(m.ms, maxMs)), lane: 0 }))
    .sort((a, b) => a.x - b.x)
    .map((m) => {
      let lane = laneEnds.findIndex((end) => m.x - end >= gap);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = m.x;
      return { ...m, lane };
    });

  // The line climbs linearly through each bucket, as the percentile estimate assumes; the bucket holding the slowest
  // sample is complete at that sample, not at the bucket's upper edge.
  const cumulative: { x: number; y: number }[] = total > 0 ? [{ x: 0, y: 0 }] : [];
  if (total > 0) {
    const last = counts.reduce((at, c, i) => (c > 0 ? i : at), 0);
    for (let i = 0; i < HIST_SIZE; i++) {
      const end = i === last && maxMs != null && maxMs > 0 ? Math.min(i + 1, Math.max(i, slotPosition(maxMs, maxMs))) : i + 1;
      cumulative.push({ x: toX(end), y: cum[i] });
      if (i === last && end < i + 1) cumulative.push({ x: toX(i + 1), y: cum[i] });
    }
  }

  return { total, yMax, yTicks, bars, edges, markers, cumulative };
}

/** "12%", "0.4%", "<0.1%" for a share 0..1. */
export function sharePct(share: number): string {
  if (!(share > 0)) return "0%";
  const p = share * 100;
  if (p < 0.1) return "<0.1%";
  return p < 10 ? `${Math.round(p * 10) / 10}%` : `${Math.round(p)}%`;
}

/** The distributions the selector can show (`?lat=`): the two headline groups, a request kind, or a step. */
export type LatencySelection = { key: string; label: string; noun: "request" | "timing" | "call"; figures: LatencyFigures; group: boolean };

export const requestKey = (kind: string) => `kind:${kind}`;
/** A stage timing is `step:<name>`, a model call `step:<step>|<model>`. */
export const stepKey = (r: Pick<StepLatencyRow, "source" | "step" | "model">) => (r.source === "stage" ? `step:${r.step}` : `step:${r.step}|${r.model ?? ""}`);

/**
 * The selection a `?lat=` value names, with its plain label from `labels`; anything unknown (or missing) falls back to
 * all ingestion, the default.
 */
export function selectLatency(
  l: Pick<LatencyOverview, "ingest" | "build" | "requests" | "steps">,
  key: string | null | undefined,
  labels: { request: (kind: string) => string; step: (r: StepLatencyRow) => string },
): LatencySelection {
  const ingest: LatencySelection = { key: "ingest", label: "All ingestion", noun: "request", figures: l.ingest, group: true };
  if (!key || key === "ingest") return ingest;
  if (key === "build") return { key, label: "App builds", noun: "request", figures: l.build, group: true };
  if (key.startsWith("kind:")) {
    const r = l.requests.find((x) => requestKey(x.kind) === key);
    if (r) return { key, label: labels.request(r.kind), noun: "request", figures: r, group: false };
  }
  if (key.startsWith("step:")) {
    const r = l.steps.find((x) => stepKey(x) === key);
    if (r) return { key, label: labels.step(r), noun: r.source === "call" ? "call" : "timing", figures: r, group: false };
  }
  return ingest;
}
