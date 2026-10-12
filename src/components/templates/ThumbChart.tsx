/**
 * A chart's shape as plain SVG, for a template thumb (TemplatePreview variant "thumb"): bars (stacked when split),
 * lines, a donut, or a funnel's shrinking bars. No axes or labels: at a thumb's size only the shape reads, and a
 * gallery of thumbs stays cheap without mounting ECharts.
 */
import type { ReactNode } from "react";
import type { GroupedSeries, SeriesPoint } from "@/lib/records";
import type { ChartConfig } from "@/lib/registry/components";
import { CardTitle } from "@/components/ui";
import { ColorCard, GlassWell } from "@/components/renderer/color-card";
import { chartInk, seriesColors } from "@/components/renderer/echarts-base";

const W = 300;
const H = 120;
/** Coordinates to the hundredth: finer is invisible at a thumb's size, and every digit is sent with the page. */
const r2 = (n: number) => Math.round(n * 100) / 100;

export function ThumbChart({
  title,
  kind,
  series,
  grouped,
  fill,
  colors: given,
}: {
  title: string;
  kind: ChartConfig["kind"] | "funnel";
  series: SeriesPoint[];
  grouped?: GroupedSeries;
  fill?: string;
  colors?: string[];
}) {
  const onColor = !!fill;
  const colors = seriesColors(given, onColor);
  const ink = chartInk(onColor);
  const split = grouped && kind !== "pie" && kind !== "funnel" ? grouped.series : [{ key: "", label: "", values: series.map((p) => p.value) }];
  const n = Math.max(1, ...split.map((s) => s.values.length));
  let shape: ReactNode;
  if (kind === "pie") {
    const total = series.reduce((a, p) => a + Math.max(0, p.value), 0) || 1;
    const r = 44;
    const c = 2 * Math.PI * r;
    const lens = series.map((p) => (Math.max(0, p.value) / total) * c);
    const starts = lens.map((_, i) => lens.slice(0, i).reduce((a, b) => a + b, 0));
    shape = (
      <g transform={`translate(${W / 2} ${H / 2 + 4}) rotate(-90)`}>
        {lens.map((len, i) => (
          <circle key={i} r={r} fill="none" stroke={colors[i % colors.length]} strokeWidth={18} strokeDasharray={`${r2(Math.max(0, len - 3))} ${r2(c)}`} strokeDashoffset={r2(-starts[i])} />
        ))}
      </g>
    );
  } else if (kind === "funnel") {
    const max = Math.max(1, ...series.map((p) => p.value));
    const h = H / Math.max(1, series.length);
    shape = series.map((p, i) => {
      const w = Math.max(6, (p.value / max) * W);
      return <rect key={i} x={r2((W - w) / 2)} y={r2(i * h + 2)} width={r2(w)} height={r2(h - 4)} rx={6} fill={colors[0]} opacity={r2(1 - i * 0.12)} />;
    });
  } else if (kind === "line") {
    const max = Math.max(1e-9, ...split.flatMap((s) => s.values));
    const min = Math.min(0, ...split.flatMap((s) => s.values));
    const y = (v: number) => H - 6 - ((v - min) / (max - min || 1)) * (H - 12);
    const x = (i: number) => (n === 1 ? W / 2 : (i / (n - 1)) * W);
    shape = split.map((s, k) => (
      <polyline key={k} points={s.values.map((v, i) => `${r2(x(i))},${r2(y(v))}`).join(" ")} fill="none" stroke={colors[k % colors.length]} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    ));
  } else {
    const totals = Array.from({ length: n }, (_, i) => split.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0));
    const max = Math.max(1e-9, ...totals);
    const slot = W / n;
    const bw = Math.min(28, slot * 0.6);
    shape = Array.from({ length: n }, (_, i) => {
      let top = H;
      const x = r2(i * slot + (slot - bw) / 2);
      return (
        <g key={i}>
          <rect x={x} y={0} width={r2(bw)} height={H} rx={6} fill={ink.track} />
          {split.map((s, k) => {
            const h = (Math.max(0, s.values[i] ?? 0) / max) * H;
            top -= h;
            // An empty segment draws nothing: leave it out rather than send it.
            if (h <= 0) return null;
            return <rect key={k} x={x} y={r2(top)} width={r2(bw)} height={r2(h)} rx={k === split.length - 1 ? 6 : 0} fill={colors[k % colors.length]} />;
          })}
        </g>
      );
    });
  }
  return (
    <ColorCard fill={fill}>
      <CardTitle>{title}</CardTitle>
      <GlassWell on={onColor}>
        <svg viewBox={`0 0 ${W} ${H + 8}`} className="block h-[180px] w-full" preserveAspectRatio={kind === "pie" ? "xMidYMid meet" : "none"} aria-hidden>
          {shape}
        </svg>
      </GlassWell>
    </ColorCard>
  );
}
