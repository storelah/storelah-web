/** Words shared by the registry schemas (components.ts) and the custom component (custom.ts). Kept apart so neither imports the other's module. */
export const AGGREGATES = ["sum", "count", "avg", "min", "max"] as const;
export const BUCKETS = ["value", "day", "week", "month"] as const;
/** Calendar periods in the app time zone ("week" starts on Monday). "year" was added later; older configs never use it. */
export const PERIODS = ["today", "week", "month", "year", "all"] as const;
export type Period = (typeof PERIODS)[number];
/** Shades of a heatmap calendar above "no entries": with the empty level, five in all. */
export const HEAT_SHADES = 4;
