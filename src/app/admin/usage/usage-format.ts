/**
 * Labels and number formats for the usage and models pages. A single model call costs a few millionths of a dollar,
 * so small costs keep three significant digits instead of rounding to 0.00.
 */
import type { UsageFlow } from "@/lib/db/schema";

export function cost(value: number, currency = "USD") {
  if (value === 0) return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(0);
  const small = Math.abs(value) < 0.01;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    ...(small ? { maximumSignificantDigits: 3 } : { minimumFractionDigits: 2, maximumFractionDigits: Math.abs(value) < 1 ? 4 : 2 }),
  }).format(value);
}

export function tokens(value: number) {
  return new Intl.NumberFormat("en-US", { notation: value >= 100_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
}

export function duration(ms: number | null) {
  if (ms == null) return "–";
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
}

export const FLOW_LABEL: Record<UsageFlow, string> = {
  build_chat: "Build chat",
  build_app: "App build",
  design_view: "Designed view",
  ingest: "Data ingestion",
  other: "Other",
};

/** The two product sides the costs are compared on; "other" is calls made outside any user request (scripts). */
export const APP_BUILDING: UsageFlow[] = ["build_chat", "build_app", "design_view"];
