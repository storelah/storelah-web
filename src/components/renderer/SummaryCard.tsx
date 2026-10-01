import type { Field } from "@/lib/db/schema";
import type { SummaryCardConfig } from "@/lib/registry/components";
import { Stat } from "@/components/ui";
import { formatValue } from "@/lib/aggregate";

const PERIOD: Record<SummaryCardConfig["period"], string> = { today: "today", week: "this week", month: "this month", all: "all time" };

export function SummaryCard({ title, config, value, field }: { title: string; config: SummaryCardConfig; value: number; field?: Field }) {
  const shown = config.aggregate === "count" || !field ? String(value) : formatValue(value, field);
  return <Stat label={title} value={shown} sub={`${config.aggregate} · ${PERIOD[config.period]}`} />;
}
