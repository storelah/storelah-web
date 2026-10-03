/** Words shared by the registry schemas (components.ts) and the custom component (custom.ts). Kept apart so neither imports the other's module. */
export const AGGREGATES = ["sum", "count", "avg", "min", "max"] as const;
export const BUCKETS = ["value", "day", "week", "month"] as const;
export const PERIODS = ["today", "week", "month", "all"] as const;
/** Shades of a heatmap calendar above "no entries": with the empty level, five in all. */
export const HEAT_SHADES = 4;
