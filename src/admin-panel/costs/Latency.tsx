/**
 * The Costs page's latency section: tiles for one ingestion and one app build end to end, the latency distribution of
 * one selection (all ingestion by default; `?lat=` picks app builds, a request kind or a step), a table per request
 * kind and "where the time goes" per step, each row with a small distribution so shapes compare at a glance. Figures
 * come from latencyOverview (src/lib/usage/costs.ts): averages are exact, p50 / p95 estimated from a fixed histogram
 * (at most one bucket off; see src/lib/usage/latency.ts). Plain HTML, server-rendered, light like the rest of the page;
 * the chart's geometry is computed in latency-chart.ts.
 */
import Link from "next/link";
import { Card, CardTitle, Empty, Stat, cx, segmented } from "@/components/ui";
import type { LatencyFigures, LatencyOverview, StepLatencyRow } from "@/lib/usage/costs";
import { TableScroll, td, th } from "../usage/CallsTable";
import { ms, num, PERIOD_PHRASE, REQUEST_LABEL, STEP_LABEL } from "./costs-format";
import { distributionGeometry, niceShareMax, requestKey, selectLatency, sharePct, shares, stepKey, type DistributionGeometry, type LatencySelection, type MarkerKey } from "./latency-chart";

const pct = (rate: number) => `${Math.round(rate * 1000) / 10}%`;

function tileSub(f: LatencyFigures) {
  if (f.count === 0) return "None in this period";
  return `p50 ${ms(f.p50Ms)}, ${num(f.count)} request${f.count === 1 ? "" : "s"}${f.errors ? `, ${pct(f.errorRate)} failed` : ""}`;
}

const stepName = (r: StepLatencyRow) => (r.source === "stage" ? (STEP_LABEL[r.step] ?? r.step) : r.step);
const stepLabel = (r: StepLatencyRow) => (r.source === "stage" ? stepName(r) : `${r.step} · ${r.model ?? "?"}`);
const requestLabel = (kind: string) => REQUEST_LABEL[kind] ?? kind;
const plural = (n: number, noun: string) => `${num(n)} ${noun}${n === 1 ? "" : "s"}`;

/** `selected` is the `?lat=` value; `selectHref` links to the page with another one, keeping the rest of the query. */
export function LatencySection({ l, selected, selectHref }: { l: LatencyOverview; selected?: string; selectHref: (key: string) => string }) {
  const sel = selectLatency(l, selected, { request: requestLabel, step: stepLabel });
  // One y scale for every row's small distribution, so heights compare across rows as well as shapes.
  const sparkMax = niceShareMax(Math.max(0, ...[...l.requests, ...l.steps].flatMap((r) => shares(r.hist))));
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Stat label="Avg ingestion request (p95)" value={l.ingest.avgMs == null ? "—" : `${ms(l.ingest.avgMs)} (${ms(l.ingest.p95Ms)})`} sub={tileSub(l.ingest)} />
        <Stat label="Avg app build request (p95)" value={l.build.avgMs == null ? "—" : `${ms(l.build.avgMs)} (${ms(l.build.p95Ms)})`} sub={tileSub(l.build)} />
      </div>

      <Card id="latency-distribution">
        <CardTitle hint="Pick a request or step in the tables below">Latency distribution</CardTitle>
        <nav className={cx(segmented.track, "mb-4")} aria-label="Distribution of">
          {(["ingest", "build"] as const).map((key) => (
            <Link key={key} href={selectHref(key)} className={segmented.item(sel.key === key)} aria-current={sel.key === key ? "true" : undefined}>
              {key === "ingest" ? "All ingestion" : "App builds"}
            </Link>
          ))}
          {!sel.group && (
            <span className={cx(segmented.item(true), "max-w-72 truncate")} aria-current="true">
              {sel.label}
            </span>
          )}
        </nav>
        <SelectedDistribution sel={sel} period={l.period} />
      </Card>

      <Card>
        <CardTitle hint="p50 / p95 estimated from a histogram; pick a row for its distribution">Latency by request</CardTitle>
        {l.requests.length === 0 ? <Empty>No timed requests in this period.</Empty> : <RequestRows rows={l.requests} sel={sel.key} selectHref={selectHref} sparkMax={sparkMax} />}
      </Card>

      <Card>
        <CardTitle hint="Average per step, slowest first">Where the time goes</CardTitle>
        {l.steps.length === 0 ? <Empty>No timed steps in this period.</Empty> : <StepRows rows={l.steps} sel={sel.key} selectHref={selectHref} sparkMax={sparkMax} />}
      </Card>
    </>
  );
}

function SelectedDistribution({ sel, period }: { sel: LatencySelection; period: LatencyOverview["period"] }) {
  const f = sel.figures;
  if (f.timed === 0) {
    return (
      <Empty>
        {f.count > 0
          ? `${sel.label}: ${plural(f.count, sel.noun)} ${PERIOD_PHRASE[period]}, none with a duration.`
          : `${sel.label}: no timed ${sel.noun}s ${PERIOD_PHRASE[period]}.`}
      </Empty>
    );
  }
  return (
    <>
      <p className="mb-1 text-sm text-ink">
        {sel.label}: {plural(f.timed, `timed ${sel.noun}`)} {PERIOD_PHRASE[period]}
      </p>
      <p className="mb-4 text-xs text-ink-3 tabular-nums">
        p50 {ms(f.p50Ms)} · avg {ms(f.avgMs)} · p95 {ms(f.p95Ms)} · slowest {ms(f.maxMs)}
        {f.errors > 0 && ` · ${plural(f.errors, "error")} not timed`}
      </p>
      <DistributionChart f={f} noun={sel.noun} />
    </>
  );
}

const MARKER_NAME: Record<MarkerKey, string> = { p50: "p50", avg: "avg", p95: "p95" };
/** Edges labelled on a phone, where all thirteen would collide: 0, 200 ms, 500 ms, 1 s, 2 s, 5 s. */
const PHONE_EDGES = new Set([0, 2, 4, 6, 8, 10]);
const LANE_PX = 18;

/**
 * A latency distribution: one column per histogram bucket (equal-width slots for ranges that widen from 100 ms to 5 s,
 * so the axis is roughly logarithmic), its height the share of the timed samples in that range; p50, avg and p95 as
 * labelled rules at their estimated position; under it the share finished by each latency (cumulative, 0–100 %),
 * on its own axis rather than a second scale on the first chart. Hovering or focusing a column shows its range, count
 * and shares; the same figures are in the table under the chart.
 */
export function DistributionChart({ f, noun }: { f: Pick<LatencyFigures, "hist" | "avgMs" | "p50Ms" | "p95Ms" | "maxMs">; noun: string }) {
  const g = distributionGeometry(f);
  const lanes = Math.max(1, ...g.markers.map((m) => m.lane + 1));
  const line = g.cumulative.map((p) => `${p.x},${100 - p.y * 100}`).join(" ");
  return (
    <figure className="m-0">
      <div className="flex">
        {/* y axis: share of samples per range */}
        <div className="relative w-11 shrink-0 text-right text-[11px] text-ink-3 tabular-nums" style={{ marginTop: lanes * LANE_PX }}>
          <div className="relative h-40">
            {g.yTicks.map((t) => (
              <span key={t.share} className="absolute right-2 translate-y-1/2 leading-none" style={{ bottom: `${t.y}%` }}>
                {sharePct(t.share)}
              </span>
            ))}
          </div>
          <div className="relative mt-6 h-16">
            {[0, 0.5, 0.95].map((s) => (
              <span key={s} className="absolute right-2 translate-y-1/2 leading-none" style={{ bottom: `${s * 100}%` }}>
                {s === 0 ? "0%" : sharePct(s)}
              </span>
            ))}
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="relative">
            {/* marker labels, in lanes so close markers never overlap */}
            <div className="relative" style={{ height: lanes * LANE_PX }}>
              {g.markers.map((m) => (
                <span
                  key={m.key}
                  className={cx(
                    "absolute z-10 bg-bg px-1 text-[11px] leading-none whitespace-nowrap text-ink-2 tabular-nums",
                    m.x < 8 ? "" : m.x > 92 ? "-translate-x-full" : "-translate-x-1/2",
                  )}
                  style={{ left: `${m.x}%`, bottom: m.lane * LANE_PX + 4 }}
                >
                  <span className="font-medium text-ink">{MARKER_NAME[m.key]}</span> {ms(m.ms)}
                </span>
              ))}
            </div>

            {/* the distribution */}
            <div className="relative h-40 border-b border-line-strong">
              {g.yTicks.slice(1).map((t) => (
                <div key={t.share} className="absolute inset-x-0 h-px bg-line" style={{ bottom: `${t.y}%` }} aria-hidden />
              ))}
              <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${g.bars.length}, minmax(0, 1fr))` }}>
                {g.bars.map((b) => (
                  <div
                    key={b.i}
                    tabIndex={0}
                    aria-label={`${b.label}: ${num(b.count)} ${noun}s, ${sharePct(b.share)}`}
                    className="group relative flex h-full items-end justify-center outline-none hover:bg-surface/60 focus-visible:bg-surface"
                  >
                    {b.count > 0 && <div className="w-[70%] max-w-6 rounded-t-[4px] bg-data" style={{ height: `max(2px, ${b.height}%)` }} />}
                    <div className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 hidden -translate-x-1/2 rounded-[var(--radius-sm)] border border-line bg-bg px-3 py-2 text-xs whitespace-nowrap group-hover:block group-focus-visible:block">
                      <p className="text-sm text-ink tabular-nums">
                        {sharePct(b.share)} <span className="text-xs text-ink-3">{plural(b.count, noun)}</span>
                      </p>
                      <p className="text-ink-2">{b.label}</p>
                      <p className="text-ink-3">{sharePct(b.cumulative)} done by then</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <Rules markers={g.markers} top={(m) => (lanes - m.lane) * LANE_PX - 4} />
          </div>

          {/* x axis: the buckets' edges */}
          <div className="relative h-5 text-[11px] text-ink-3 tabular-nums" aria-hidden>
            {g.edges.map((e, i) => (
              <span
                key={e.ms}
                className={cx("absolute top-1 leading-none whitespace-nowrap", i === 0 ? "" : "-translate-x-1/2", !PHONE_EDGES.has(i) && "hidden sm:block")}
                style={{ left: `${e.x}%` }}
              >
                {e.label}
              </span>
            ))}
          </div>

          {/* cumulative: share finished by each latency */}
          <div className="relative mt-1 h-16 border-b border-line-strong">
            {[0.5, 0.95].map((s) => (
              <div key={s} className="absolute inset-x-0 h-px bg-line" style={{ bottom: `${s * 100}%` }} aria-hidden />
            ))}
            <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <polygon points={`0,100 ${line} 100,100`} fill="var(--color-data)" fillOpacity={0.1} />
              <polyline points={line} fill="none" stroke="var(--color-data)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
            <Rules markers={g.markers} top={() => 0} />
            <span className="absolute top-0 left-1 bg-bg/80 text-[11px] leading-none text-ink-3">finished by</span>
          </div>
        </div>
      </div>

      <figcaption className="mt-4 space-y-1 text-xs text-ink-3">
        <p>
          Each column is one latency range, and its height is the share of timed {noun}s that took that long. The ranges widen as latency grows (100 ms
          steps to 300 ms, then up to 5 s wide), so the slots are equal but the scale is close to logarithmic: compare columns as shares, not as time per
          ms. The lower plot is the share finished by each latency; it crosses 50 % at p50 and 95 % at p95.
        </p>
        <p>Durations are stored only by range, so p50 and p95 are interpolated inside their range and can be off by up to its width; the average is exact.</p>
      </figcaption>

      <details className="mt-3 text-xs">
        <summary className="cursor-pointer text-ink-2 hover:text-ink">Show as table</summary>
        <TableScroll minWidth={420}>
          <thead>
            <tr className="border-b border-line">
              <th className={th}>Latency</th>
              <th className={cx(th, "text-right")}>{noun[0].toUpperCase() + noun.slice(1)}s</th>
              <th className={cx(th, "text-right")}>Share</th>
              <th className={cx(th, "text-right")}>Finished by then</th>
            </tr>
          </thead>
          <tbody>
            {g.bars.map((b) => (
              <tr key={b.i} className="border-b border-line last:border-0">
                <td className={td}>{b.label}</td>
                <td className={cx(td, "text-right")}>{num(b.count)}</td>
                <td className={cx(td, "text-right")}>{sharePct(b.share)}</td>
                <td className={cx(td, "text-right")}>{sharePct(b.cumulative)}</td>
              </tr>
            ))}
          </tbody>
        </TableScroll>
      </details>
    </figure>
  );
}

type Marker = DistributionGeometry["markers"][number];

/** p50 / avg / p95 as vertical rules (avg dashed), from `top` (px) to the bottom of the plot they are drawn in. */
function Rules({ markers, top }: { markers: Marker[]; top: (m: Marker) => number }) {
  return markers.map((m) => (
    <div
      key={m.key}
      className={cx("pointer-events-none absolute bottom-0 w-0 border-l", m.key === "avg" ? "border-dashed border-ink-2" : "border-ink")}
      style={{ left: `${m.x}%`, top: top(m) }}
      aria-hidden
    />
  ));
}

/** A row's distribution at sparkline size: the same twelve ranges, one shared y scale (`yMax`) across the table. */
function DistributionSpark({ f, yMax, label }: { f: LatencyFigures; yMax: number; label: string }) {
  if (f.timed === 0) return <span className="text-xs text-ink-3">Not timed</span>;
  const g = distributionGeometry(f, { yMax });
  const peak = g.bars.reduce((a, b) => (b.share > a.share ? b : a));
  return (
    <div
      className="flex h-6 w-24 items-end gap-[2px] border-b border-line-strong"
      role="img"
      aria-label={`${label}: most in ${peak.label} (${sharePct(peak.share)}), p50 ${ms(f.p50Ms)}, p95 ${ms(f.p95Ms)}`}
      title={`Most in ${peak.label} (${sharePct(peak.share)}); p50 ${ms(f.p50Ms)}, p95 ${ms(f.p95Ms)}`}
    >
      {g.bars.map((b) => (
        <div key={b.i} className="flex h-full flex-1 items-end">
          {b.count > 0 && <div className="w-full rounded-t-[2px] bg-data" style={{ height: `max(1px, ${b.height}%)` }} />}
        </div>
      ))}
    </div>
  );
}

function FigureCells({ f }: { f: LatencyFigures }) {
  return (
    <>
      <td className={cx(td, "text-right")}>{num(f.count)}</td>
      <td className={cx(td, "text-right text-ink")}>{ms(f.avgMs)}</td>
      <td className={cx(td, "text-right")}>{ms(f.p50Ms)}</td>
      <td className={cx(td, "text-right")}>{ms(f.p95Ms)}</td>
    </>
  );
}

type RowsProps<T> = { rows: T[]; sel: string; selectHref: (key: string) => string; sparkMax: number };

function RequestRows({ rows, sel, selectHref, sparkMax }: RowsProps<LatencyOverview["requests"][number]>) {
  return (
    <TableScroll minWidth={820}>
      <thead>
        <tr className="border-b border-line">
          <th className={th}>Request</th>
          <th className={cx(th, "w-28")}>Distribution</th>
          <th className={cx(th, "text-right")}>Count</th>
          <th className={cx(th, "text-right")}>Avg</th>
          <th className={cx(th, "text-right")}>p50</th>
          <th className={cx(th, "text-right")}>p95</th>
          <th className={cx(th, "text-right")}>Errors</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const key = requestKey(r.kind);
          return (
            <tr key={r.kind} className={cx("relative border-b border-line last:border-0 hover:bg-surface", key === sel && "bg-surface")}>
              <td className={td}>
                <Link href={selectHref(key)} className="after:absolute after:inset-0 hover:underline" aria-current={key === sel ? "true" : undefined}>
                  {requestLabel(r.kind)}
                </Link>
                <span className="block font-mono text-xs text-ink-3">{r.kind}</span>
              </td>
              <td className={cx(td, "align-middle")}>
                <DistributionSpark f={r} yMax={sparkMax} label={requestLabel(r.kind)} />
              </td>
              <FigureCells f={r} />
              <td className={cx(td, "text-right", r.errors > 0 && "text-bad")}>
                {num(r.errors)} <span className="text-xs text-ink-3">{pct(r.errorRate)}</span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </TableScroll>
  );
}

/** One row per step; the bar is the step's average as a share of the slowest average, its figures written beside it. */
function StepRows({ rows, sel, selectHref, sparkMax }: RowsProps<StepLatencyRow>) {
  const max = Math.max(1, ...rows.map((r) => r.avgMs ?? 0));
  return (
    <TableScroll minWidth={960}>
      <thead>
        <tr className="border-b border-line">
          <th className={th}>Step</th>
          <th className={cx(th, "w-48")}>Avg</th>
          <th className={cx(th, "w-28")}>Distribution</th>
          <th className={cx(th, "text-right")}>Count</th>
          <th className={cx(th, "text-right")}>Avg</th>
          <th className={cx(th, "text-right")}>p50</th>
          <th className={cx(th, "text-right")}>p95</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const key = stepKey(r);
          return (
            <tr key={key} className={cx("relative border-b border-line last:border-0 hover:bg-surface", key === sel && "bg-surface")}>
              <td className={cx(td, "max-w-72")}>
                <Link href={selectHref(key)} className="block truncate after:absolute after:inset-0 hover:underline" aria-current={key === sel ? "true" : undefined}>
                  {stepName(r)}
                </Link>
                <span className="block truncate font-mono text-xs text-ink-3">{r.source === "stage" ? r.step : `model call · ${r.model}`}</span>
              </td>
              <td className={cx(td, "align-middle")}>
                <div className="h-1.5 w-full rounded-full bg-surface">
                  <div className="h-1.5 rounded-full bg-data" style={{ width: `${Math.max(2, ((r.avgMs ?? 0) / max) * 100)}%` }} title={`${stepName(r)}: avg ${ms(r.avgMs)}`} />
                </div>
              </td>
              <td className={cx(td, "align-middle")}>
                <DistributionSpark f={r} yMax={sparkMax} label={stepLabel(r)} />
              </td>
              <FigureCells f={r} />
            </tr>
          );
        })}
      </tbody>
    </TableScroll>
  );
}
