import type { Field } from "@/lib/db/schema";
import type { SummaryCardConfig } from "@/lib/registry/components";
import { Stat } from "@/components/ui";
import { shortNumber, shortValue } from "@/lib/format";
import { Short } from "@/components/ui/Short";

const PERIOD: Record<SummaryCardConfig["period"], string> = { today: "today", week: "this week", month: "this month", all: "all time" };

export function SummaryCard({ title, config, value, field }: { title: string; config: SummaryCardConfig; value: number; field?: Field }) {
  // Shortened from 1,000 up so a long figure fits the tile; the exact figure on hover or tap.
  const shown = config.aggregate === "count" || !field ? shortNumber(value) : shortValue(value, field);
  return <Stat label={title} value={<Short {...shown} />} sub={`${config.aggregate} · ${PERIOD[config.period]}`} />;
}
