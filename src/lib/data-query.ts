/**
 * What narrows and orders one Data table on the web's app page, as it travels in the URL: the page's own address
 * (`/apps/[slug]?t=expenses&q=…`) and the rows route's (GET /api/collections/[id]/rows), so a reload keeps it and Load
 * more reads the next page in the same order.
 *
 *   q=<words>                 search, in the words Data shows (src/lib/records.ts searchWhere)
 *   f=<field>:<value>         repeatable, the page-filter format (@storelah/shared/records/filters): a select's choice
 *                             value, or "true" / "false" for a yes or no field
 *   period=<preset>           on the table's own date field: this_month, last_30_days or this_year (none is all)
 *   sort=<field>:<asc|desc>   one column's order
 *
 * Every key is checked against the table's fields: anything that doesn't resolve is dropped, never an error, and never
 * reaches SQL as text (the loaders bind it). Pure, so the client builds its links with it and tests need no database.
 */
import { parsePageFilters, type FilterCollection, type PageFilter } from "@storelah/shared/records/filters";

/** The periods a table's date can be narrowed to; none means all. */
export const DATA_PERIODS = ["this_month", "last_30_days", "this_year"] as const;
export type DataPeriod = (typeof DATA_PERIODS)[number];
export const PERIOD_WORDS: Record<DataPeriod, string> = { this_month: "This month", last_30_days: "Last 30 days", this_year: "This year" };

export type ColumnSort = { field: string; dir: "asc" | "desc" };

export type DataQuery = { q: string; filters: PageFilter[]; period: DataPeriod | null; sort: ColumnSort | null };

/** The most of a search that counts: past this she's typing a sentence, not looking for a row. */
export const MAX_SEARCH = 100;

/** What the query reads of a table: its fields, and its own date field (the period's). */
export type QueryTable = FilterCollection & { dateFieldKey: string | null };

type Raw = string | readonly string[] | null | undefined;

const first = (raw: Raw): string => (typeof raw === "string" ? raw : (raw?.[0] ?? ""));

/** A field a column can be ordered by: any but a place, whose stored JSON has no order worth reading. */
export const isSortable = (field: { type: string } | undefined): boolean => !!field && field.type !== "location";

/** The search params as a checked query for `table`. */
export function parseDataQuery(raw: { q?: Raw; f?: Raw; period?: Raw; sort?: Raw }, table: QueryTable): DataQuery {
  const q = first(raw.q).trim().slice(0, MAX_SEARCH);
  const f = typeof raw.f === "string" ? raw.f : raw.f ? [...raw.f] : undefined;
  const filters = parsePageFilters(f, [table]);
  const p = first(raw.period);
  const period = table.dateFieldKey && (DATA_PERIODS as readonly string[]).includes(p) ? (p as DataPeriod) : null;
  const [field, dir] = first(raw.sort).split(":");
  const sort: ColumnSort | null = isSortable(table.fields.find((x) => x.key === field)) && (dir === "asc" || dir === "desc") ? { field, dir } : null;
  return { q, filters, period, sort };
}

/** Whether anything narrows the rows (the order doesn't). */
export const isNarrowed = (query: DataQuery): boolean => query.q !== "" || query.filters.length > 0 || query.period !== null;

/** The query back to search params, in a fixed order (so equal queries give equal strings), leaving out what's unset. */
export function dataQueryParams(query: DataQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.q) params.set("q", query.q);
  for (const f of query.filters) for (const v of f.values) params.append("f", `${f.field}:${v}`);
  if (query.period) params.set("period", query.period);
  if (query.sort) params.set("sort", `${query.sort.field}:${query.sort.dir}`);
  return params;
}
