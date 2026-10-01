/** Pure helpers turning records into what chart / summary / calendar components render. */
import type { Field, RecordRow } from "@/lib/db/schema";
import type { ChartConfig, SummaryCardConfig } from "@/lib/registry/components";

const TZ = "Asia/Kuala_Lumpur";

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

function aggregate(values: number[], kind: ChartConfig["y"]["aggregate"], count: number): number {
  switch (kind) {
    case "count":
      return count;
    case "sum":
      return values.reduce((a, b) => a + b, 0);
    case "avg":
      return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
    case "min":
      return values.length ? Math.min(...values) : 0;
    case "max":
      return values.length ? Math.max(...values) : 0;
  }
}

function bucketOf(value: unknown, bucket: ChartConfig["x"]["bucket"]): string {
  if (bucket === "value") return value == null ? "(none)" : String(value);
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return "(no date)";
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d); // YYYY-MM-DD
  if (bucket === "day") return day;
  if (bucket === "month") return day.slice(0, 7);
  // week: Monday of that week
  const local = new Date(`${day}T00:00:00Z`);
  const dow = (local.getUTCDay() + 6) % 7;
  local.setUTCDate(local.getUTCDate() - dow);
  return local.toISOString().slice(0, 10);
}

export function chartSeries(records: RecordRow[], cfg: ChartConfig, fields: Field[]) {
  const groups = new Map<string, number[]>();
  const counts = new Map<string, number>();
  for (const r of records) {
    const key = bucketOf(r.data[cfg.x.field], cfg.x.bucket);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const v = cfg.y.field ? num(r.data[cfg.y.field]) : null;
    if (v !== null) groups.set(key, [...(groups.get(key) ?? []), v]);
  }
  const keys = [...counts.keys()];
  const xField = fields.find((f) => f.key === cfg.x.field);
  const choiceLabel = new Map((xField?.options.choices ?? []).map((c) => [c.value, c.label]));
  const sorted = cfg.x.bucket === "value" ? keys.sort() : keys.sort();
  return sorted.map((k) => ({
    label: choiceLabel.get(k) ?? k,
    value: Math.round(aggregate(groups.get(k) ?? [], cfg.y.aggregate, counts.get(k) ?? 0) * 100) / 100,
  }));
}

function periodStart(period: SummaryCardConfig["period"]): Date | null {
  if (period === "all") return null;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  const start = new Date(`${today}T00:00:00+08:00`);
  if (period === "today") return start;
  if (period === "week") {
    const dow = (start.getUTCDay() + 6) % 7;
    start.setUTCDate(start.getUTCDate() - dow);
    return start;
  }
  return new Date(`${today.slice(0, 7)}-01T00:00:00+08:00`);
}

export function summaryValue(records: RecordRow[], cfg: SummaryCardConfig, dateField?: Field) {
  const from = periodStart(cfg.period);
  const inPeriod = records.filter((r) => {
    if (!from) return true;
    const raw = dateField ? r.data[dateField.key] : undefined;
    const d = raw ? new Date(String(raw)) : r.createdAt;
    return d >= from;
  });
  const values = cfg.field ? inPeriod.map((r) => num(r.data[cfg.field!])).filter((v): v is number => v !== null) : [];
  return Math.round(aggregate(values, cfg.aggregate, inPeriod.length) * 100) / 100;
}

export function formatValue(value: unknown, field?: Field): string {
  if (value == null || value === "") return "";
  if (!field) return String(value);
  switch (field.type) {
    case "currency":
      return new Intl.NumberFormat("en-MY", { style: "currency", currency: field.options.currency ?? "MYR" }).format(Number(value));
    case "number":
      return `${value}${field.options.unit ? ` ${field.options.unit}` : ""}`;
    case "boolean":
      return value ? "Yes" : "No";
    case "select":
      return field.options.choices?.find((c) => c.value === value)?.label ?? String(value);
    case "datetime":
      return new Intl.DateTimeFormat("en-MY", { dateStyle: "medium", timeStyle: "short", timeZone: TZ }).format(new Date(String(value)));
    default:
      return String(value);
  }
}
