import type { CSSProperties } from "react";
import type { Field } from "@/lib/db/schema";
import { addLocalDays, shortNumber } from "@/lib/format";
import type { DayBucket, WeekdayHourBucket } from "@/lib/records";
import type { HeatmapConfig } from "@/lib/registry/components";
import { CardTitle, cx, Empty } from "@/components/ui";
import { cardFill, ColorCard } from "./color-card";
import { heatLegendLabels, heatLevel, heatStyle, heatThresholds } from "./heat-scale";
import {
  HEATMAP_WEEKDAYS as WEEKDAYS,
  heatDayName as dayName,
  heatmapFormat as formatter,
  hourGrid,
  hourLabel,
  spanLabel,
  yearGrid,
  type HeatFmt as Fmt,
} from "@storelah/shared/render/heatmap";

/**
 * When things happen, as shaded cells (CSS grid, drawn on the server; no canvas), in one of two layouts:
 *  - year: the last 365 days ending today, a column per week (Monday on top) like GitHub's contributions, with month
 *    labels; on a narrow card it scrolls sideways and opens on today (the right end). A caption gives the total and
 *    the active days.
 *  - weekday_hour: a row per weekday, a column per hour; on a narrow card the hours are binned in threes.
 * Shades follow the month heatmap (heat-scale.ts): empty, then up to four steps of the data colour.
 * `days` (year) and `cells` (weekday_hour) come already grouped from SQL (dayBuckets, weekdayHourBuckets).
 */
export function HeatmapComponent({
  title,
  config,
  today,
  days = [],
  cells = [],
  field,
  colors,
  labels = true,
}: {
  title: string;
  config: HeatmapConfig;
  /** Local today, YYYY-MM-DD: the last day of a year heatmap. */
  today: string;
  days?: DayBucket[];
  cells?: WeekdayHourBucket[];
  /** The field a sum adds up, to format its values (money, units). */
  field?: Field;
  /** The app palette's series colours; the first fills a colour card (`card: "color"`). */
  colors?: string[];
  /** Each cell's label (tooltip and accessible name). Off for a template thumb: inert, hidden and too small to point at. */
  labels?: boolean;
}) {
  const fmt = formatter(config, field);
  const fill = cardFill(config.card, colors);
  if (config.layout === "weekday_hour") {
    return (
      <ColorCard fill={fill}>
        <CardTitle hint="By weekday and hour">{title}</CardTitle>
        {cells.length === 0 ? <Empty>Nothing recorded yet.</Empty> : <WeekdayHour config={config} cells={cells} fmt={fmt} labels={labels} />}
      </ColorCard>
    );
  }
  return (
    <ColorCard fill={fill}>
      <CardTitle hint="Last 12 months">{title}</CardTitle>
      {days.length === 0 ? <Empty>Nothing in the last year yet.</Empty> : <Year config={config} today={today} days={days} fmt={fmt} labels={labels} />}
    </ColorCard>
  );
}

// ---- year ------------------------------------------------------------------------------------------------------------

function Year({ config, today, days, fmt, labels }: { config: HeatmapConfig; today: string; days: DayBucket[]; fmt: Fmt; labels: boolean }) {
  const { first, start, weeks, months } = yearGrid(today);
  const byDay = new Map(days.map((d) => [d.day, d]));
  const shown = days.filter((d) => d.day >= first && d.day <= today);
  const steps = heatThresholds(config.thresholds, shown.map((d) => d.value), config.aggregate === "count");
  const total = shown.reduce((s, d) => s + d.value, 0);

  const columns: CSSProperties = { gridTemplateColumns: `repeat(${weeks}, minmax(11px, 1fr))` };
  return (
    <div>
      <div className="flex gap-2 text-[11px] text-ink-3">
        {/* Weekday labels stay put while the weeks scroll. Mon, Wed, Fri, as on GitHub. */}
        <div className="grid shrink-0 grid-rows-[16px_repeat(7,minmax(0,1fr))] gap-[3px] pr-0.5">
          <span />
          {WEEKDAYS.map((d, i) => (
            <span key={d} className="flex items-center leading-none">
              {i % 2 === 0 && i < 6 ? d : ""}
            </span>
          ))}
        </div>
        {/* rtl on the scroller (ltr inside) makes it open scrolled to the end, on today, without any script. The min
            width sits on the ltr wrapper, not the grids: a wider grid would spill out of the wrapper's right side, which
            an rtl scroller clips instead of scrolling to, hiding today. */}
        <div className="scrollbar-none min-w-0 flex-1 overflow-x-auto [direction:rtl]">
          <div className="[direction:ltr]" style={{ minWidth: weeks * 14 }}>
            <div className="grid h-4 gap-[3px]" style={columns}>
              {months.map((m) => (
                <span key={m.col} className="whitespace-nowrap leading-none" style={{ gridColumn: m.col + 1 }}>
                  {m.label}
                </span>
              ))}
            </div>
            <div className="grid grid-flow-col grid-rows-7 gap-[3px] pt-[3px]" style={columns}>
              {Array.from({ length: weeks * 7 }, (_, i) => {
                const day = addLocalDays(start, i);
                if (day < first || day > today) return <span key={day} aria-hidden />;
                const entry = byDay.get(day);
                const level = entry ? heatLevel(entry.value, steps) : 0;
                const label = labels ? `${dayName(day)}: ${entry ? fmt.full(entry.value) : "nothing"}` : undefined;
                return (
                  <span
                    key={day}
                    {...(label && { title: label, "aria-label": label })}
                    className={cx("aspect-square rounded-[3px]", level === 0 && "bg-surface", day === today && "ring-1 ring-ink-3 ring-offset-1 ring-offset-bg")}
                    style={level ? heatStyle(level, steps.length) : undefined}
                  />
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <p className="text-xs text-ink-3">
          <span className="font-medium text-ink-2">{config.aggregate === "sum" ? fmt.short(total) : `${shortNumber(total).short} ${total === 1 ? "entry" : "entries"}`}</span>{" "}
          on {shown.length} active {shown.length === 1 ? "day" : "days"}
        </p>
        <Legend steps={steps} fmt={fmt.short} whole={config.aggregate === "count"} />
      </div>
    </div>
  );
}

// ---- weekday x hour --------------------------------------------------------------------------------------------------

/**
 * Both resolutions are drawn and a container query shows one: hourly where the card is wide enough for 24 legible
 * columns, three-hour bins below that (a phone). Each has its own scale, since a bin holds three hours' worth.
 */
function WeekdayHour({ config, cells, fmt, labels }: { config: HeatmapConfig; cells: WeekdayHourBucket[]; fmt: Fmt; labels: boolean }) {
  return (
    <div className="@container">
      <div className="hidden @md:block">
        <HourGrid config={config} cells={cells} fmt={fmt} bin={1} labels={labels} />
      </div>
      <div className="@md:hidden">
        <HourGrid config={config} cells={cells} fmt={fmt} bin={3} labels={labels} />
      </div>
    </div>
  );
}

function HourGrid({ config, cells, fmt, bin, labels }: { config: HeatmapConfig; cells: WeekdayHourBucket[]; fmt: Fmt; bin: 1 | 3; labels: boolean }) {
  const cols = 24 / bin;
  const grid = hourGrid(cells, bin);
  const steps = heatThresholds(config.thresholds?.map((t) => t * bin), grid.flat(), config.aggregate === "count");
  const columns: CSSProperties = { gridTemplateColumns: `32px repeat(${cols}, minmax(0, 1fr))` };
  return (
    <div className="text-[11px] text-ink-3">
      <div className="grid gap-[3px] pb-1" style={columns}>
        <span />
        {Array.from({ length: cols }, (_, i) => (
          <span key={i} className="leading-none">
            {bin === 3 || i % 3 === 0 ? hourLabel(i * bin) : ""}
          </span>
        ))}
      </div>
      <div className={cx("grid", bin === 1 ? "gap-[3px]" : "gap-1")} style={columns}>
        {grid.flatMap((row, d) => [
          <span key={`l${d}`} className="flex items-center leading-none">
            {WEEKDAYS[d]}
          </span>,
          ...row.map((v, i) => {
            const level = heatLevel(v, steps);
            const label = labels ? `${WEEKDAYS[d]} ${spanLabel(i * bin, i * bin + bin)}: ${v ? fmt.full(v) : "nothing"}` : undefined;
            return (
              <span
                key={`${d}-${i}`}
                {...(label && { title: label, "aria-label": label })}
                className={cx("aspect-square", bin === 1 ? "rounded-[3px]" : "rounded-[6px]", level === 0 && "bg-surface")}
                style={level ? heatStyle(level, steps.length) : undefined}
              />
            );
          }),
        ])}
      </div>
      <div className="mt-4 flex justify-end">
        <Legend steps={steps} fmt={fmt.short} whole={config.aggregate === "count"} />
      </div>
    </div>
  );
}

// ---- legend ----------------------------------------------------------------------------------------------------------

function Legend({ steps, fmt, whole }: { steps: number[]; fmt: (v: number) => string; whole: boolean }) {
  const labels = heatLegendLabels(steps, fmt, whole);
  return (
    <div className="flex flex-wrap items-end gap-x-1.5 gap-y-2 text-[11px] text-ink-3">
      <span className="pb-0.5 pr-1">Less</span>
      <Swatch label="0" />
      {steps.map((_, i) => (
        <Swatch key={i} label={labels[i]} style={heatStyle(i + 1, steps.length)} />
      ))}
      <span className="pb-0.5 pl-1">More</span>
    </div>
  );
}

function Swatch({ label, style }: { label: string; style?: CSSProperties }) {
  return (
    <span className="flex flex-col items-center gap-1">
      <span className={cx("h-3 w-3 rounded-[3px]", !style && "bg-surface ring-1 ring-line")} style={style} />
      <span className="tabular-nums">{label}</span>
    </span>
  );
}
