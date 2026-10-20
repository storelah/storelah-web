/** Words shared by the registry schemas (components.ts) and the custom component (custom.ts). Kept apart so neither imports the other's module. */
export const AGGREGATES = ["sum", "count", "avg", "min", "max"] as const;
export const BUCKETS = ["value", "day", "week", "month"] as const;
/** Calendar periods in the app time zone ("week" starts on Monday). "year" was added later; older configs never use it. */
export const PERIODS = ["today", "week", "month", "year", "all"] as const;
export type Period = (typeof PERIODS)[number];
/** Shades of a heatmap calendar above "no entries": with the empty level, five in all. */
export const HEAT_SHADES = 4;
/** Which group of a custom view's series a value or placeholder reads: the highest or the lowest. */
export const SERIES_PICKS = ["top", "bottom"] as const;
export type SeriesPickKind = (typeof SERIES_PICKS)[number];
/**
 * A custom view's text placeholder: {name} (a value query, a row's field, or today) or {series_name.top} /
 * {series_name.bottom} (the name of a series' highest or lowest group). Read by the checks in custom.ts and by
 * render/custom.ts, which must agree on it.
 */
export const PLACEHOLDER = /\{([a-z][a-z0-9_]*)(?:\.(top|bottom))?\}/g;
