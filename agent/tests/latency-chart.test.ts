/**
 * The Costs dashboard's latency distribution: the histogram carried on every latency figure, shares and cumulative
 * shares, bucket labels, the chart geometry (column heights, marker positions and label lanes, the cumulative line),
 * the `?lat=` selector, and the export's bucket columns. Pure functions; no database, no network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { bucketEdgesMs, emptyHist, HIST_SIZE, percentile, slotPosition } from "@/lib/usage/latency";

process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
const { figuresOf } = await import("@/lib/usage/costs");
const { bucketLabel, cumulativeShares, distributionGeometry, edgeLabel, niceShareMax, requestKey, selectLatency, sharePct, shares, stepKey } = await import(
  "@/admin-panel/costs/latency-chart"
);
const { HIST_COLUMNS } = await import("@/admin-panel/costs/export");

const histWith = (pairs: [number, number][]) => {
  const h = emptyHist();
  for (const [i, c] of pairs) h[i] = c;
  return h;
};
const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test("figuresOf carries the summed histogram, a copy that adds up to the timed samples", () => {
  const hist = histWith([[2, 3], [5, 1], [11, 1]]);
  const f = figuresOf({ count: 6, timed: 5, errors: 1, sumMs: 20_000, maxMs: 12_000, hist });
  assert.deepEqual(f.hist, hist);
  assert.notEqual(f.hist, hist);
  assert.equal(f.hist.length, HIST_SIZE);
  assert.equal(f.hist.reduce((a, b) => a + b, 0), f.timed);
  assert.deepEqual(figuresOf({ count: 0, timed: 0, errors: 0, sumMs: 0, maxMs: 0, hist: emptyHist() }).hist, emptyHist());
});

test("bucketEdgesMs: twelve lower edges from 0, the last bucket open above 10 s", () => {
  assert.deepEqual([...bucketEdgesMs], [0, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000]);
  assert.equal(bucketEdgesMs.length, HIST_SIZE);
});

test("slotPosition: bucket index plus the fraction through its range; the open bucket ends at the max", () => {
  assert.equal(slotPosition(0), 0);
  assert.equal(slotPosition(50), 0.5);
  assert.equal(slotPosition(100), 1);
  assert.equal(slotPosition(150), 1.5);
  assert.equal(slotPosition(1250), 6.5);
  assert.equal(slotPosition(4000), 9.5);
  assert.equal(slotPosition(7500), 10.5);
  assert.equal(slotPosition(15_000, 20_000), 11.5);
  assert.equal(slotPosition(20_000, 20_000), 12);
  assert.equal(slotPosition(15_000), 11.5); // no max: the open bucket is taken as 10–20 s
});

test("labels: edges and ranges read as people say them", () => {
  assert.deepEqual(bucketEdgesMs.map(edgeLabel), ["0", "100 ms", "200 ms", "300 ms", "500 ms", "750 ms", "1 s", "1.5 s", "2 s", "3 s", "5 s", "10 s"]);
  assert.deepEqual(
    Array.from({ length: HIST_SIZE }, (_, i) => bucketLabel(i)),
    ["≤ 100 ms", "100–200 ms", "200–300 ms", "300–500 ms", "500–750 ms", "750 ms–1 s", "1–1.5 s", "1.5–2 s", "2–3 s", "3–5 s", "5–10 s", "> 10 s"],
  );
  assert.deepEqual([0, 0.0004, 0.004, 0.125, 0.5, 1].map(sharePct), ["0%", "<0.1%", "0.4%", "13%", "50%", "100%"]);
});

test("shares and cumulative shares; an empty histogram is all zeros", () => {
  const h = histWith([[1, 1], [3, 2], [7, 1]]);
  assert.deepEqual(shares(h), histWith([[1, 0.25], [3, 0.5], [7, 0.25]]));
  const cum = cumulativeShares(h);
  assert.deepEqual([cum[0], cum[1], cum[2], cum[3], cum[6], cum[7], cum[11]], [0, 0.25, 0.25, 0.75, 0.75, 1, 1]);
  assert.deepEqual(shares(emptyHist()), emptyHist());
  assert.deepEqual(shares([-3, Number.NaN, 2]), histWith([[2, 1]]));
  assert.deepEqual([0, 0.03, 0.05, 0.07, 0.33, 0.55, 0.81, 1].map(niceShareMax), [0.05, 0.05, 0.05, 0.1, 0.4, 0.6, 1, 1]);
});

test("geometry: equal slots, heights against a clean y max, markers on the slot scale in label lanes", () => {
  // 10 samples: 4 in 300–500 ms, 4 in 1–1.5 s, 2 in 3–5 s.
  const hist = histWith([[3, 4], [6, 4], [9, 2]]);
  const f = { hist, avgMs: 1_400, p50Ms: percentile(hist, 0.5, 4_200), p95Ms: percentile(hist, 0.95, 4_200), maxMs: 4_200 };
  const g = distributionGeometry(f);
  assert.equal(g.total, 10);
  assert.equal(g.yMax, 0.4);
  assert.deepEqual(g.yTicks.map((t) => t.y), [0, 50, 100]);
  assert.equal(g.bars.length, HIST_SIZE);
  close(g.bars[1].x, 100 / 12);
  close(g.bars[0].width, 100 / 12);
  assert.deepEqual(g.bars.map((b) => Math.round(b.height)), [0, 0, 0, 100, 0, 0, 100, 0, 0, 50, 0, 0]);
  assert.deepEqual([g.bars[3].count, g.bars[3].share, g.bars[3].cumulative, g.bars[3].label], [4, 0.4, 0.4, "300–500 ms"]);
  assert.equal(g.edges.length, HIST_SIZE);
  assert.deepEqual([g.edges[6].label, g.edges[6].x], ["1 s", 50]);

  // p50: rank 5 is the first of four in 1–1.5 s → 1 125 ms, a quarter through slot 6.
  const by = Object.fromEntries(g.markers.map((m) => [m.key, m]));
  assert.equal(f.p50Ms, 1_125);
  close(by.p50.x, (6.25 / 12) * 100);
  close(by.avg.x, (6.8 / 12) * 100);
  assert.ok(by.p95.x > (9 / 12) * 100 && by.p95.x < (10 / 12) * 100);
  // p50 and avg are 4.6 % apart: avg moves up a lane; p95 is far enough for the first lane.
  assert.deepEqual([by.p50.lane, by.avg.lane, by.p95.lane], [0, 1, 0]);
  assert.deepEqual(
    g.markers.map((m) => m.key),
    ["p50", "avg", "p95"],
  );
});

test("geometry: the cumulative line starts at 0, crosses 50 % at the p50 marker and ends at the slowest sample", () => {
  const hist = histWith([[3, 4], [6, 4], [9, 2]]);
  const maxMs = 4_200;
  const p50 = percentile(hist, 0.5, maxMs)!;
  const g = distributionGeometry({ hist, avgMs: 1_400, p50Ms: p50, p95Ms: percentile(hist, 0.95, maxMs), maxMs });
  assert.deepEqual(g.cumulative[0], { x: 0, y: 0 });
  // Interpolate the line at the p50 marker's x: it reads 50 %.
  const x = g.markers.find((m) => m.key === "p50")!.x;
  const k = g.cumulative.findIndex((p) => p.x >= x);
  const [a, b] = [g.cumulative[k - 1], g.cumulative[k]];
  close(a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x), 0.5, 1e-6);
  // The 3–5 s bucket is complete at 4.2 s (60 % of the way through slot 9), then the line stays flat at 100 %.
  assert.ok(g.cumulative.some((p) => Math.abs(p.x - (9.6 / 12) * 100) < 1e-9 && p.y === 1));
  assert.deepEqual(g.cumulative.at(-1), { x: 100, y: 1 });
  // p95 sits where the line crosses 95 %.
  const x95 = g.markers.find((m) => m.key === "p95")!.x;
  const j = g.cumulative.findIndex((p) => p.x >= x95);
  const [c, d] = [g.cumulative[j - 1], g.cumulative[j]];
  close(c.y + ((d.y - c.y) * (x95 - c.x)) / (d.x - c.x), 0.95, 1e-3);
});

test("geometry: a shared y max for small multiples, and nothing to draw when nothing was timed", () => {
  const g = distributionGeometry({ hist: histWith([[0, 1], [1, 1]]), avgMs: 120, p50Ms: 100, p95Ms: 190, maxMs: 195 }, { yMax: 1 });
  assert.equal(g.yMax, 1);
  assert.deepEqual([g.bars[0].height, g.bars[1].height], [50, 50]);
  const none = distributionGeometry({ hist: emptyHist(), avgMs: null, p50Ms: null, p95Ms: null, maxMs: null });
  assert.equal(none.total, 0);
  assert.deepEqual(none.markers, []);
  assert.deepEqual(none.cumulative, []);
  assert.ok(none.bars.every((b) => b.height === 0));
});

test("selector: ingest by default, app builds, a request kind, a stage or a model call; unknown falls back", () => {
  const fig = (timed: number) => figuresOf({ count: timed, timed, errors: 0, sumMs: timed * 100, maxMs: 100, hist: histWith([[0, timed]]) });
  const l = {
    ingest: fig(5),
    build: fig(2),
    requests: [{ kind: "ingest.web_text", ...fig(3) }],
    steps: [
      { source: "stage" as const, step: "capture.decide", model: null, ...fig(4) },
      { source: "call" as const, step: "decide", model: "qwen-plus", ...fig(6) },
    ],
  };
  const labels = { request: (k: string) => `R ${k}`, step: (r: { step: string }) => `S ${r.step}` };
  assert.equal(selectLatency(l, undefined, labels).key, "ingest");
  assert.equal(selectLatency(l, "nonsense", labels).key, "ingest");
  assert.deepEqual(
    (({ key, label, noun, group }) => ({ key, label, noun, group }))(selectLatency(l, "build", labels)),
    { key: "build", label: "App builds", noun: "request", group: true },
  );
  assert.equal(requestKey("ingest.web_text"), "kind:ingest.web_text");
  const k = selectLatency(l, "kind:ingest.web_text", labels);
  assert.deepEqual([k.label, k.figures.timed, k.group], ["R ingest.web_text", 3, false]);
  assert.equal(stepKey(l.steps[0]), "step:capture.decide");
  assert.equal(stepKey(l.steps[1]), "step:decide|qwen-plus");
  assert.deepEqual([selectLatency(l, "step:capture.decide", labels).noun, selectLatency(l, "step:capture.decide", labels).figures.timed], ["timing", 4]);
  assert.deepEqual([selectLatency(l, "step:decide|qwen-plus", labels).noun, selectLatency(l, "step:decide|qwen-plus", labels).figures.timed], ["call", 6]);
  assert.equal(selectLatency(l, "kind:missing", labels).key, "ingest");
});

test("export: one count column per bucket, le_100ms … le_10000ms then gt_10000ms", () => {
  assert.deepEqual(HIST_COLUMNS, [
    "le_100ms",
    "le_200ms",
    "le_300ms",
    "le_500ms",
    "le_750ms",
    "le_1000ms",
    "le_1500ms",
    "le_2000ms",
    "le_3000ms",
    "le_5000ms",
    "le_10000ms",
    "gt_10000ms",
  ]);
});
