/**
 * Demos of the chart components (src/lib/registry/charts.ts) for the components docs: the real renderers fed sample
 * results shaped exactly like their loaders return (src/lib/records-charts.ts). Each export lists one docs entry's
 * examples; page.tsx hands them to a VariantCarousel, which shows one at a time. Deterministic data, anchored on today,
 * so the page renders the same on every load of a day.
 */
import { BurndownComponent } from "@/components/renderer/BurndownComponent";
import { ChartComponent } from "@/components/renderer/ChartComponent";
import { FunnelComponent } from "@/components/renderer/FunnelComponent";
import { HeatmapComponent } from "@/components/renderer/HeatmapComponent";
import { addLocalDays } from "@/lib/format";
import type { DayBucket, GroupedSeries, WeekdayHourBucket } from "@/lib/records";
import type { BurndownConfig, ChartSeriesOptions, FunnelConfig, HeatmapConfig } from "@/lib/registry/charts";
import type { ChartConfig } from "@/lib/registry/components";
import { colored, colorSlide, type PaletteName } from "./palettes";
import { EXPENSES } from "./samples";
import type { DocVariant } from "./VariantCarousel";

const amount = EXPENSES.fields.find((f) => f.key === "amount");

// ---- funnel ----------------------------------------------------------------------------------------------------------

const PIPELINE = [
  { label: "Enquiry", value: 124 },
  { label: "Viewing booked", value: 81 },
  { label: "Offer made", value: 37 },
  { label: "Deposit paid", value: 19 },
  { label: "Keys handed over", value: 14 },
];

export function funnelVariants(): DocVariant[] {
  const count = (look?: PaletteName) => {
    const config: FunnelConfig = { collection: "leads", stage: "stage", aggregate: "count" };
    return <FunnelComponent title="Tenant pipeline" {...(look ? colored(config, look) : { config })} stages={PIPELINE} />;
  };
  return [
    { name: "Count", node: count() },
    { name: colorSlide("Count", "purple"), node: count("purple") },
    { name: colorSlide("Count", "blue"), node: count("blue") },
  ];
}

// ---- heatmap ---------------------------------------------------------------------------------------------------------

/** A year of workouts ending today: most weekdays, fewer weekends, a two-week break in the middle, rising lately. */
function yearDays(today: string): DayBucket[] {
  const out: DayBucket[] = [];
  for (let i = 0; i < 365; i++) {
    const day = addLocalDays(today, -i);
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    const seed = (i * 37 + weekday * 11) % 17;
    if ((i > 180 && i < 195) || seed < (weekday === 0 || weekday === 6 ? 9 : 5)) continue;
    const count = 1 + (seed % 3) + (i < 60 && seed % 2 ? 1 : 0);
    out.push({ day, count, value: count });
  }
  return out;
}

/** When a café's orders come in: breakfast and lunch rushes on weekdays, late brunch at weekends. */
function hourCells(): WeekdayHourBucket[] {
  const out: WeekdayHourBucket[] = [];
  for (let weekday = 1; weekday <= 7; weekday++) {
    const weekend = weekday >= 6;
    for (let hour = 7; hour <= 21; hour++) {
      const rush = weekend ? (hour >= 10 && hour <= 13 ? 9 : 0) : hour === 8 || hour === 9 ? 8 : hour === 12 || hour === 13 ? 11 : 0;
      const count = rush + ((weekday * 3 + hour * 5) % 4) + (hour >= 18 && weekday === 5 ? 5 : 0);
      if (count > 0) out.push({ weekday, hour, count, value: count });
    }
  }
  return out;
}

export function heatmapVariants(today: string): DocVariant[] {
  const year = (look?: PaletteName) => {
    const config: HeatmapConfig = { collection: "workouts", layout: "year", dateField: "date", aggregate: "count" };
    return <HeatmapComponent title="Workouts" {...(look ? colored(config, look) : { config })} today={today} days={yearDays(today)} />;
  };
  const hours = (look?: PaletteName) => {
    const config: HeatmapConfig = { collection: "orders", layout: "weekday_hour", dateField: "ordered_at", aggregate: "count" };
    return <HeatmapComponent title="When orders come in" {...(look ? colored(config, look) : { config })} today={today} cells={hourCells()} />;
  };
  return [
    { name: "Year", wide: true, node: year() },
    { name: "Weekday × hour", node: hours() },
    { name: colorSlide("Year", "green"), wide: true, node: year("green") },
    { name: colorSlide("Weekday × hour", "purple"), node: hours("purple") },
  ];
}

// ---- burndown --------------------------------------------------------------------------------------------------------

/** Spending on the days of `range` up to today: about `daily` a day, with quiet days and a few big shops. */
function spendDays(range: { from: string; to: string }, today: string, daily: number): DayBucket[] {
  const out: DayBucket[] = [];
  for (let day = range.from, i = 0; day < range.to && day <= today; day = addLocalDays(day, 1), i++) {
    const seed = (i * 29 + 7) % 13;
    if (seed < 3) continue;
    const value = Math.round(daily * (0.4 + seed / 9) * (seed === 12 ? 2.4 : 1) * 100) / 100;
    out.push({ day, count: 1 + (seed % 3), value });
  }
  return out;
}

export function burndownVariants(today: string): DocVariant[] {
  const monthly: BurndownConfig = { collection: "expenses", field: "amount", dateField: "date", budget: 1500, period: "month" };
  // The range burndownRange (records-charts.ts) gives this config, worked out here so the docs need no database module.
  const [y, m] = today.split("-").map(Number);
  const monthRange = { from: `${today.slice(0, 7)}-01`, to: new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10) };
  const month = (look?: PaletteName) => (
    <BurndownComponent
      title="Groceries budget"
      {...(look ? colored(monthly, look) : { config: monthly })}
      range={monthRange}
      today={today}
      days={spendDays(monthRange, today, 38)}
      field={amount}
    />
  );
  return [
    { name: "Month", node: month() },
    { name: colorSlide("Month", "orange"), node: month("orange") },
    { name: colorSlide("Month", "blue"), node: month("blue") },
  ];
}

// ---- stacked / grouped bars ------------------------------------------------------------------------------------------

const WEEKLY_BY_CATEGORY: GroupedSeries = {
  labels: ["1 Sep", "8 Sep", "15 Sep", "22 Sep", "29 Sep", "6 Oct"],
  series: [
    { key: "food", label: "Food", values: [142, 118, 165, 131, 150, 97] },
    { key: "transport", label: "Transport", values: [64, 58, 71, 49, 66, 40] },
    { key: "bills", label: "Bills", values: [0, 126.4, 0, 0, 212, 0] },
    { key: "fun", label: "Fun", values: [36, 0, 88, 54, 0, 22] },
  ],
};

const MONTHLY_BY_MEMBER: GroupedSeries = {
  labels: ["Jul", "Aug", "Sep", "Oct"],
  series: [
    { key: "aisyah", label: "Aisyah", values: [14, 18, 16, 9] },
    { key: "daniel", label: "Daniel", values: [11, 9, 15, 7] },
    { key: "mei", label: "Mei Ling", values: [8, 12, 10, 6] },
  ],
};

const stacked = (look?: PaletteName) => {
  const config: ChartConfig & ChartSeriesOptions = { collection: "expenses", kind: "bar", x: { field: "date", bucket: "week" }, y: { aggregate: "sum", field: "amount" }, series: "category" };
  return <ChartComponent title="Weekly spending" {...(look ? colored(config, look) : { config })} series={[]} grouped={WEEKLY_BY_CATEGORY} />;
};

export function stackedChartVariants(): DocVariant[] {
  return [
    { name: "Stacked", node: stacked() },
    {
      name: "Grouped",
      node: (
        <ChartComponent
          title="Chores done"
          config={{ collection: "chores", kind: "bar", x: { field: "date", bucket: "month" }, y: { aggregate: "count" }, series: "member", stack: "grouped" }}
          series={[]}
          grouped={MONTHLY_BY_MEMBER}
        />
      ),
    },
  ];
}

/** The stacked chart on a colour card; page.tsx puts it after the plain chart examples, with the other colour slides. */
export function stackedChartColorVariants(): DocVariant[] {
  return [{ name: colorSlide("Stacked", "orange"), node: stacked("orange") }];
}
