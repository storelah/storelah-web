/**
 * A template's Overview drawn from its spec and made-up entries (sampleRecords), with no database: the template
 * pages and the "publish your app as a template" preview. A template never carries anyone's entries, so this always
 * draws the samples, never the publisher's data.
 *
 * The same components as the real app, with the props the real loaders would give them (src/lib/templates/
 * preview-data.ts), laid out by the same rules (src/components/renderer/bento.ts: the Overview's component types, page
 * order, filter chips above their cards, tile sizes) in the same masonry bento, without dragging (StaticBento), in the
 * app's palette (activeTheme: the chart colours and colour cards, and the accent tokens on the box).
 *
 * - "full": the Overview an app made from the template opens on. Like the app, it leaves out forms and tables (they
 *   live in its My data view). Filter chips are drawn inert.
 * - "thumb": a small picture of the first six cards for a gallery card: laid out at a wide page's width, scaled down,
 *   inert and hidden from assistive tech (the card around it names the template). Charts are drawn as light static
 *   SVG instead of mounting ECharts, so a gallery of thumbs stays cheap.
 *
 * A Server Component; the interactive pieces inside (charts, the bento's packing) are client components.
 */
import type { CSSProperties, ReactNode } from "react";
import { addLocalDays } from "@/lib/format";
import type { CalendarConfig, ChartConfig, SummaryCardConfig } from "@/lib/registry/components";
import type { BurndownConfig, ChartSeriesOptions, FunnelConfig, HeatmapConfig } from "@/lib/registry/charts";
import type { CustomConfig } from "@/lib/registry/custom";
import type { FilterChipsConfig, KanbanConfig, UpcomingConfig } from "@/lib/registry/lists";
import type { GoalConfig, LeaderboardConfig, StreakConfig, SummaryCompareConfig } from "@/lib/registry/metrics";
import type { GroupedSeries, SeriesPoint } from "@/lib/records";
import { activeTheme, themeVars } from "@/lib/themes";
import {
  previewBurndown,
  previewCalendar,
  previewChart,
  previewCustom,
  previewFilterChips,
  previewFunnel,
  previewGoal,
  previewHeatmap,
  previewKanban,
  previewLeaderboard,
  previewStreak,
  previewSummary,
  previewTables,
  previewUpcoming,
  type PreviewTable,
} from "@/lib/templates/preview-data";
import { sampleRecords } from "@/lib/templates/sample";
import type { TemplateComponent, TemplateSpec } from "@/lib/templates/spec";
import { CardTitle } from "@/components/ui";
import { arrangeOverview, OVERVIEW_TYPES, tileOf } from "@/components/renderer/bento";
import { BurndownComponent } from "@/components/renderer/BurndownComponent";
import { CalendarComponent } from "@/components/renderer/CalendarComponent";
import { ChartComponent } from "@/components/renderer/ChartComponent";
import { cardFill, ColorCard, GlassWell } from "@/components/renderer/color-card";
import { CustomComponent } from "@/components/renderer/CustomComponent";
import { chartInk, seriesColors } from "@/components/renderer/echarts-base";
import { LocalFilterChips } from "@/components/renderer/FilterChips";
import { Fit } from "@/components/renderer/Fit";
import { FunnelComponent } from "@/components/renderer/FunnelComponent";
import { GoalComponent } from "@/components/renderer/GoalComponent";
import { HeatmapComponent } from "@/components/renderer/HeatmapComponent";
import { KanbanComponent } from "@/components/renderer/KanbanComponent";
import { LeaderboardComponent } from "@/components/renderer/LeaderboardComponent";
import { StaticBento, type BentoTile } from "@/components/renderer/SortableBento";
import { StreakComponent } from "@/components/renderer/StreakComponent";
import { SummaryCard } from "@/components/renderer/SummaryCard";
import { UpcomingComponent } from "@/components/renderer/UpcomingComponent";
import { ScaledBox } from "./ScaledBox";

/** Cards in a thumb, and the width its page is laid out at before it is scaled down. */
const THUMB_CARDS = 6;
const THUMB_WIDTH = 1040;
/** Left out of a thumb: filter chips say little at a thumb's size. */
const THUMB_SKIPS = new Set(["filter_chips"]);

type Comp = TemplateComponent & { id: string };

export function TemplatePreview({ spec, today, variant = "full" }: { spec: TemplateSpec; today: string; variant?: "full" | "thumb" }) {
  const thumb = variant === "thumb";
  const tables = previewTables(spec, sampleRecords(spec, today), today);
  const theme = activeTheme({ color: spec.app.color ?? null, themed: spec.app.themed ?? true });
  const colors = theme?.chart;
  const style = theme ? (Object.fromEntries(themeVars(theme)) as CSSProperties) : undefined;

  // The Overview's components, as the app page shows them (OVERVIEW_TYPES: no forms or tables).
  const overview = spec.components.map((c, i): Comp => ({ ...c, id: `${i}-${c.type}` })).filter((c) => (OVERVIEW_TYPES as string[]).includes(c.type));
  const { shown } = arrangeOverview(overview);
  // A thumb is the top of the page: its first cards, leaving out the chips that only narrow them.
  const comps = thumb ? shown.filter((c) => !THUMB_SKIPS.has(c.type)).slice(0, THUMB_CARDS) : shown;

  const tiles = comps.map((comp): BentoTile => {
    const { size, fit } = tileOf(comp);
    const table = tables.get((comp.config as { collection: string }).collection);
    const drawn = table ? draw(comp, table) : <Problem>Unknown table in {comp.title}</Problem>;
    return {
      id: comp.id,
      size,
      className: "flex min-w-0 flex-col [&>*]:grow",
      node: fit ? <Fit width={fit}>{drawn}</Fit> : drawn,
    };
  });

  function draw(comp: Comp, t: PreviewTable): ReactNode {
    const { col } = t;
    const field = (key: string | undefined) => (key ? col.fields.find((f) => f.key === key) : undefined);
    switch (comp.type) {
      case "summary_card": {
        const config = comp.config as SummaryCardConfig & SummaryCompareConfig;
        const { value, previous } = previewSummary(t, config, today);
        return <SummaryCard title={comp.title} config={config} value={value} previous={previous} field={field(config.field)} colors={colors} />;
      }
      case "chart": {
        const config = comp.config as ChartConfig & ChartSeriesOptions;
        const { series, grouped } = previewChart(t, config, today);
        if (thumb) return <ThumbChart title={comp.title} kind={config.kind} series={series} grouped={grouped} fill={cardFill(config.card, colors)} colors={colors} />;
        return <ChartComponent title={comp.title} config={config} series={series} grouped={grouped} colors={colors} />;
      }
      case "funnel": {
        const config = comp.config as FunnelConfig;
        const stages = previewFunnel(t, config, today);
        if (thumb) return <ThumbChart title={comp.title} kind="funnel" series={stages} fill={cardFill(config.card, colors)} colors={colors} />;
        return <FunnelComponent title={comp.title} config={config} stages={stages} colors={colors} field={field(config.field)} />;
      }
      case "heatmap": {
        const config = comp.config as HeatmapConfig;
        const { days, cells } = previewHeatmap(t, config, today);
        return <HeatmapComponent title={comp.title} config={config} today={today} days={days} cells={cells} field={field(config.field)} colors={colors} />;
      }
      case "burndown": {
        const config = comp.config as BurndownConfig;
        const { range, days } = previewBurndown(t, config, today);
        if (thumb) {
          const byDay = new Map(days.map((d) => [d.day, d.value]));
          let total = 0;
          const points: SeriesPoint[] = [];
          for (let day = range.from; day < range.to && day <= today; day = addLocalDays(day, 1)) points.push({ label: day, value: (total += byDay.get(day) ?? 0) });
          return <ThumbChart title={comp.title} kind="line" series={points} fill={cardFill(config.card, colors)} colors={colors} />;
        }
        return <BurndownComponent title={comp.title} config={config} range={range} today={today} days={days} colors={colors} field={field(config.field)} />;
      }
      case "goal": {
        const config = comp.config as GoalConfig;
        const { value, pace } = previewGoal(t, config, today);
        // The gauge is an ECharts canvas: a thumb draws the ring instead.
        const shownConfig = thumb && config.style === "gauge" ? { ...config, style: "ring" as const } : config;
        return <GoalComponent title={comp.title} config={shownConfig} value={value} pace={pace} field={config.aggregate !== "count" ? field(config.field) : undefined} colors={colors} />;
      }
      case "streak": {
        const config = comp.config as StreakConfig;
        const { streak, days } = previewStreak(t, config, today);
        return <StreakComponent title={comp.title} config={config} streak={streak} days={days} today={today} field={field(config.field)} colors={colors} />;
      }
      case "leaderboard": {
        const config = comp.config as LeaderboardConfig;
        const points = previewLeaderboard(t, config, today);
        return <LeaderboardComponent title={comp.title} config={config} points={points} field={config.aggregate !== "count" ? field(config.field) : undefined} colors={colors} />;
      }
      case "upcoming": {
        const config = comp.config as UpcomingConfig;
        return (
          <UpcomingComponent
            title={comp.title}
            today={today}
            rows={previewUpcoming(t, config, today)}
            titleField={field(config.titleField)}
            subtitleField={field(config.subtitleField)}
            statusField={field(config.statusField)}
            allDone={config.doneValue != null}
            fill={cardFill(config.card, colors)}
          />
        );
      }
      case "kanban": {
        const config = comp.config as KanbanConfig;
        const { groups, sums } = previewKanban(t, config);
        return (
          <KanbanComponent
            title={comp.title}
            groups={groups}
            sums={sums}
            titleField={field(config.titleField)}
            subtitleField={field(config.subtitleField)}
            amountField={field(config.amountField)}
            dateField={field(config.dateField)}
            sumField={field(config.sumField)}
            fill={cardFill(config.card, colors)}
          />
        );
      }
      case "filter_chips": {
        const config = comp.config as FilterChipsConfig;
        const { choices, counts } = previewFilterChips(t, config);
        return (
          <Inert>
            <LocalFilterChips title={comp.title} choices={choices} counts={counts} />
          </Inert>
        );
      }
      case "calendar": {
        const config = comp.config as CalendarConfig;
        const heatField = config.heat?.field ? field(config.heat.field) : undefined;
        return (
          <CalendarComponent
            title={comp.title}
            today={today}
            days={previewCalendar(t, config, today)}
            titleField={field(config.titleField)}
            config={config}
            heatField={heatField}
            colors={colors}
          />
        );
      }
      case "custom": {
        const config = comp.config as CustomConfig;
        // A thumb leaves out a view's chart blocks (ECharts); its other blocks draw as they are.
        const shownConfig = thumb ? { ...config, blocks: config.blocks.filter((b) => b.type !== "chart") } : config;
        return <CustomComponent title={comp.title} config={shownConfig} collection={col} data={previewCustom(t, config.queries, today)} colors={colors} />;
      }
      default:
        return <Problem>No preview for {comp.type}</Problem>;
    }
  }

  if (thumb) {
    return (
      <div inert aria-hidden style={style}>
        <ScaledBox width={THUMB_WIDTH} className="aspect-[16/10] w-full">
          <div className="p-4">
            <StaticBento tiles={tiles} columns={4} scaled />
          </div>
        </ScaledBox>
      </div>
    );
  }
  return (
    <div style={style}>
      <StaticBento tiles={tiles} />
    </div>
  );
}

/** Drawn for real but takes no input: what would write to the database. */
function Inert({ children }: { children: ReactNode }) {
  return (
    <div inert className="flex min-w-0 select-none flex-col *:grow">
      {children}
    </div>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return <div className="surface p-5 text-sm text-bad">{children}</div>;
}

// ---- thumb charts ----------------------------------------------------------------------------------------------------

const W = 300;
const H = 120;

/**
 * A chart's shape as plain SVG, for a thumb: bars (stacked when split), lines, a donut, or a funnel's shrinking bars.
 * No axes or labels: at a thumb's size only the shape reads.
 */
function ThumbChart({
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
          <circle key={i} r={r} fill="none" stroke={colors[i % colors.length]} strokeWidth={18} strokeDasharray={`${Math.max(0, len - 3)} ${c}`} strokeDashoffset={-starts[i]} />
        ))}
      </g>
    );
  } else if (kind === "funnel") {
    const max = Math.max(1, ...series.map((p) => p.value));
    const h = H / Math.max(1, series.length);
    shape = series.map((p, i) => {
      const w = Math.max(6, (p.value / max) * W);
      return <rect key={i} x={(W - w) / 2} y={i * h + 2} width={w} height={h - 4} rx={6} fill={colors[0]} opacity={1 - i * 0.12} />;
    });
  } else if (kind === "line") {
    const max = Math.max(1e-9, ...split.flatMap((s) => s.values));
    const min = Math.min(0, ...split.flatMap((s) => s.values));
    const y = (v: number) => H - 6 - ((v - min) / (max - min || 1)) * (H - 12);
    const x = (i: number) => (n === 1 ? W / 2 : (i / (n - 1)) * W);
    shape = split.map((s, k) => (
      <polyline key={k} points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke={colors[k % colors.length]} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    ));
  } else {
    const totals = Array.from({ length: n }, (_, i) => split.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0));
    const max = Math.max(1e-9, ...totals);
    const slot = W / n;
    const bw = Math.min(28, slot * 0.6);
    shape = Array.from({ length: n }, (_, i) => {
      let top = H;
      return (
        <g key={i}>
          <rect x={i * slot + (slot - bw) / 2} y={0} width={bw} height={H} rx={6} fill={ink.track} />
          {split.map((s, k) => {
            const h = (Math.max(0, s.values[i] ?? 0) / max) * H;
            top -= h;
            return <rect key={k} x={i * slot + (slot - bw) / 2} y={top} width={bw} height={h} rx={k === split.length - 1 ? 6 : 0} fill={colors[k % colors.length]} />;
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
