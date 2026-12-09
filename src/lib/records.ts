/**
 * Record reads. Each component asks the database for exactly what it draws:
 * a summary card gets one number, a chart gets its buckets, a table gets one
 * page, a calendar gets one month. Nothing here loads a collection in bulk, so
 * the cost of opening an app does not grow with the number of entries.
 *
 * Every query is scoped to one collection (an index range on
 * records_collection_occurred or records_collection_seq) and runs inside
 * withTenant, so row-level security applies. Each also names its tenant
 * (inCollection), so a policy mistake alone cannot leak another tenant's rows.
 *
 * Field keys are always bound as parameters (`data->>$1`), never spliced into
 * the SQL text.
 */
import { sql, type SQL } from "drizzle-orm";
import type { CollectionWithFields } from "@/lib/apps";
import { withTenant } from "@/lib/db/client";
import { addLocalDays, APP_TZ, localToday } from "@/lib/format";
import { isDay } from "@storelah/shared/records/period-preset";
import { MAX_ROWS_PER_TABLE } from "@/lib/limits";
import type { PageFilter } from "@/lib/page-filters";
import { isSeq, isTimestampText, isUuid } from "@/lib/route-checks";
import { pickAmountFieldKey } from "@/lib/registry/fields";
import { isNoteField } from "@storelah/shared/registry/fields";
import type { CalendarConfig, ChartConfig, SummaryCardConfig, TableConfig } from "@/lib/registry/components";
import type { TableData } from "@storelah/shared/templates/spec";
import type { ResponseOf } from "@storelah/shared/api/contracts";
import type { CustomFilter, CustomQuery } from "@/lib/registry/custom";
import type { Period } from "@/lib/registry/vocab";
import {
  MAX_CUSTOM_ROWS,
  MAX_DATE_BUCKETS,
  MAX_DAY_SPAN,
  MAX_GROUPS,
  MAX_PAGE_SIZE,
  MAX_PER_GROUP,
  MAX_SERIES,
  MAX_UPCOMING,
  MAX_VALUE_BUCKETS,
  bucketLabel,
  NONE_BUCKET,
  NONE_LABEL,
  OTHER_SERIES,
  PAGE_SIZE,
  periodRange,
  previousPeriodToDate,
  round2,
  TODAY_ROWS,
  type DayRange,
} from "@/lib/records-shape";
// The result types live in the shared package (the Expo app reads the same bodies); re-exported for the web importers.
import type {
  CalendarDay,
  CustomResult,
  DayBucket,
  GroupedSeries,
  RowGroup,
  SeriesOrder,
  SeriesPoint,
  Streak,
  TablePage,
  TableRow,
  UpcomingRow,
  WeekdayHourBucket,
} from "@storelah/shared/records/component-data";
import type { GroupPoint, ItemRow, ProgressLine, TopValue } from "@storelah/shared/widgets/data";
import type { ReadJob } from "@storelah/shared/blocks/data";
import type { BlockReadResult, BlockRow } from "@storelah/shared/records/component-data";
export type { CalendarDay, CustomResult, DayBucket, GroupedSeries, RowGroup, SeriesOrder, SeriesPoint, Streak, TablePage, TableRow, UpcomingRow, WeekdayHourBucket };

// The pure half (periods, bounds) lives in records-shape.ts, shared with the template preview; re-exported here so
// the loaders' callers keep one import.
export { MAX_DAY_SPAN, MAX_GROUPS, MAX_PER_GROUP, MAX_SERIES, MAX_UPCOMING, OTHER_SERIES, periodRange, type DayRange };

/** What a loader needs of a collection. A CollectionWithFields always fits. */
export type RecordCol = Pick<CollectionWithFields, "id" | "dateFieldKey" | "fields">;
type Col = RecordCol;

/** The rows of one collection of one tenant. RLS already limits rows to the tenant; this says so again, explicitly. */
function inCollection(tenantId: string, collectionId: string): SQL {
  return sql`tenant_id = ${tenantId}::uuid and collection_id = ${collectionId}::uuid`;
}

/** A field's value as text / as JSON / as a number (null when it is not a number). */
const text = (key: string) => sql`data->>${key}::text`;
const json = (key: string) => sql`data->${key}::text`;
/** A location field's words: its `label`, or the value itself when it was stored as plain text. */
const placeText = (key: string) => sql`coalesce(${json(key)}->>'label', case when jsonb_typeof(${json(key)}) = 'string' then ${text(key)} end)`;
/**
 * A field's value as text for grouping, sorting and comparing: a place by its words (placeText), never its stored JSON
 * with coordinates; every other type as data->>key. Use this, not text(), wherever the field's type is known.
 */
/** A note's marks, `**`, `*` and `<u>`/`</u>`, as Postgres reads a regular expression (the search's plain words). */
const NOTE_MARKS_RE = "\\*+|</?u>";
const fieldText = (col: Pick<Col, "fields">, key: string) => (col.fields.find((f) => f.key === key)?.type === "location" ? placeText(key) : text(key));
const num = (key: string) => sql`case when jsonb_typeof(${json(key)}) = 'number' then (${text(key)})::numeric end`;
/**
 * A yes or no field as isYes (@storelah/shared/records/filters) reads it: only true is yes, never set is no. The voice
 * agent's tools read through it too (agent/llm/tools.ts).
 */
export const yesSql = (key: string) => sql`(${json(key)} is not distinct from 'true'::jsonb)`;
/**
 * A field's value as the bucket a grouping puts it in: a yes or no as "true" or "false" (yesSql, so one never set is
 * "false"), else its words (fieldText). A template's preview buckets the same way (templates/preview-data.ts bucketValue).
 */
export const bucketValueSql = (col: Pick<Col, "fields">, key: string) =>
  col.fields.find((f) => f.key === key)?.type === "boolean" ? sql`case when ${yesSql(key)} then 'true' else 'false' end` : fieldText(col, key);

/**
 * A date field's value as a timestamp. The collection's own date field is the
 * typed, indexed column `occurred_at`; any other date field is parsed from the
 * JSON value by record_ts(), which returns null instead of failing.
 */
const ts = (col: Col, key: string) => (key === col.dateFieldKey ? sql`occurred_at` : sql`record_ts(${text(key)})`);

// ---- periods and page filters -------------------------------------------------

/**
 * The app time zone's UTC offset. APP_TZ (Asia/Kuala_Lumpur) has no daylight saving, so one offset holds all
 * year; record_ts() makes the same assumption.
 */
const TZ_OFFSET = "+08:00";

/** The instant a local day (YYYY-MM-DD) starts. */
const dayStart = (day: string) => new Date(`${day}T00:00:00${TZ_OFFSET}`);

/** `and <when> in the range` (the collection's date by default), or nothing for no range. */
export function rangeSql(range: DayRange | null, when: SQL = sql`occurred_at`): SQL {
  if (!range) return sql``;
  return sql`and ${when} >= ${dayStart(range.from).toISOString()}::timestamptz and ${when} < ${dayStart(range.to).toISOString()}::timestamptz`;
}

/**
 * A period as a WHERE fragment on the collection's date, bounded on both ends: an entry dated after the period (a
 * to-do due next week, tomorrow's meal) is not this period's, so "Due this week" counts only this week.
 */
function periodSql(period: Period | undefined): SQL {
  return rangeSql(period ? periodRange(period) : null);
}

/**
 * The page filters (src/lib/page-filters.ts) that apply to this collection, as `and ...` (nothing when none apply).
 * Every loader below ANDs it into its WHERE; a new loader should too. Values are bound, field keys too.
 */
export function pageWhere(col: Pick<Col, "id">, filters: PageFilter[] | undefined): SQL {
  const parts = (filters ?? [])
    .filter((f) => f.collectionId === col.id && f.values.length > 0)
    .map((f) => {
      if (f.kind === "boolean") {
        const yes = f.values.includes("true");
        const no = f.values.includes("false");
        if (yes && no) return sql``;
        // "false" also matches an entry where the box was never ticked (no value).
        return sql`and ${yesSql(f.field)} = ${yes}`;
      }
      return sql`and ${text(f.field)} in (${sql.join(
        f.values.map((v) => sql`${v}`),
        sql`, `,
      )})`;
    });
  return sql.join(parts, sql` `);
}

// ---- summary card ------------------------------------------------------------

/** select count, sum, avg, min, max of one numeric field over the matching entries of a collection. */
function aggregateSql(tenantId: string, col: Col, field: string | undefined, where: SQL) {
  const v = field ? num(field) : sql`null::numeric`;
  return sql`
    select count(*)::int as count, sum(v) as sum, avg(v) as avg, min(v) as min, max(v) as max
    from (select ${v} as v from records where ${inCollection(tenantId, col.id)} ${where}) s`;
}

type AggregateRow = { count: number; sum: string | null; avg: string | null; min: string | null; max: string | null };

/**
 * One aggregate over the period. Returns a single number. `previous` gives the same figure for the previous period
 * up to the same point (a KPI's "vs last month": 1 to 19 Sep on 19 Oct, previousPeriodToDate); with "all" there is
 * no previous period and it is ignored.
 */
export async function summaryValue(
  tenantId: string,
  col: Col,
  cfg: Pick<SummaryCardConfig, "aggregate" | "field" | "period">,
  filters?: PageFilter[],
  previous = false,
): Promise<number> {
  const period = previous && cfg.period ? rangeSql(previousPeriodToDate(cfg.period)) : periodSql(cfg.period);
  const where = sql`${period} ${pageWhere(col, filters)}`;
  const { rows } = await withTenant(tenantId, (tx) => tx.execute<AggregateRow>(aggregateSql(tenantId, col, cfg.field, where)));
  return round2(rows[0]?.[cfg.aggregate]);
}

// ---- today -------------------------------------------------------------------

/**
 * Today's entries in the app time zone, by the collection's date field: the newest TODAY_ROWS (by entry number) and
 * the day's total of its amount field (pickAmountFieldKey) over every entry of the day, not just these, in one query
 * (the window sum runs before the limit). An entry with no date is not today's, even though occurred_at falls back to
 * when it was created. Without a date field: the latest entries and no total. Home's Today card draws this.
 */
export async function todayEntries(tenantId: string, col: Col): Promise<{ rows: TableRow[]; sum: number | null }> {
  const date = col.dateFieldKey;
  const amount = date ? pickAmountFieldKey(col.fields) : null;
  const day = date ? sql`and ${text(date)} <> '' ${rangeSql(periodRange("today"))}` : sql``;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<TableRow & { sum: string | null }>(sql`
      select id, seq, data, source, ${amount ? sql`sum(${num(amount)}) over ()` : sql`null::numeric`} as sum
      from records where ${inCollection(tenantId, col.id)} ${day}
      order by seq desc limit ${TODAY_ROWS}`),
  );
  return { rows: rows.map(({ id, seq, data, source }) => ({ id, seq, data, source })), sum: amount ? round2(rows[0]?.sum) : null };
}

// ---- chart -------------------------------------------------------------------

type SeriesSpec = {
  x: { field: string; bucket: ChartConfig["x"]["bucket"] };
  y: { aggregate: ChartConfig["y"]["aggregate"]; field?: string };
  order?: SeriesOrder;
};

/** A bucket label: the raw value, or the local day / Monday of the week / month of a date field. */
function bucketSql(col: Col, x: SeriesSpec["x"]): SQL {
  if (x.bucket === "value") return sql`coalesce(${bucketValueSql(col, x.field)}, '(none)')`;
  const local = sql`(${ts(col, x.field)} at time zone ${APP_TZ})`;
  const label =
    x.bucket === "day"
      ? sql`to_char(${local}, 'YYYY-MM-DD')`
      : x.bucket === "week"
        ? sql`to_char(date_trunc('week', ${local}), 'YYYY-MM-DD')` // Monday of that week
        : sql`to_char(${local}, 'YYYY-MM')`;
  return sql`coalesce(${label}, '(no date)')`;
}

/** The aggregate of `v` over a group. Empty groups give 0, never null. */
function aggSql(aggregate: SeriesSpec["y"]["aggregate"]): SQL {
  return {
    count: sql`count(*)`,
    sum: sql`coalesce(sum(v), 0)`,
    avg: sql`coalesce(avg(v), 0)`,
    min: sql`coalesce(min(v), 0)`,
    max: sql`coalesce(max(v), 0)`,
  }[aggregate];
}

/** Position of a value among a select field's choices (1-based; null when not a choice). Choice values are bound. */
function choicePosition(col: Col, field: string, expr: SQL): SQL {
  const choices = col.fields.find((f) => f.key === field)?.options.choices ?? [];
  if (choices.length === 0) return sql`null::int`;
  return sql`array_position(array[${sql.join(
    choices.map((c) => sql`${c.value}`),
    sql`, `,
  )}]::text[], ${expr})`;
}

/** ORDER BY for a series' buckets (x and value are the output columns). */
function bucketOrder(col: Col, spec: SeriesSpec): SQL {
  if (spec.x.bucket !== "value") return sql`x desc`;
  if (spec.order === "value_desc") return sql`value desc, x asc`;
  if (spec.order === "choice") return sql`${choicePosition(col, spec.x.field, sql`x`)} asc nulls last, x asc`;
  return sql`x asc`;
}

/** The GROUP BY behind a chart: one row per bucket, newest date buckets or first value buckets, at most `limit`. */
function seriesSql(tenantId: string, col: Col, spec: SeriesSpec, where: SQL, limit?: number) {
  const byDate = spec.x.bucket !== "value";
  const y = spec.y.field ? num(spec.y.field) : sql`null::numeric`;
  return sql`
    select x, ${aggSql(spec.y.aggregate)} as value
    from (select ${bucketSql(col, spec.x)} as x, ${y} as v from records where ${inCollection(tenantId, col.id)} ${where}) s
    group by x
    order by ${bucketOrder(col, spec)}
    limit ${Math.min(limit ?? Infinity, byDate ? MAX_DATE_BUCKETS : MAX_VALUE_BUCKETS)}`;
}

/** A select field's choice labels by value. */
const choiceLabels = (col: Col, field: string) => new Map((col.fields.find((f) => f.key === field)?.options.choices ?? []).map((c) => [c.value, c.label]));

/** Rows of seriesSql as points: oldest date bucket first, select values shown by their choice label. */
function seriesPoints(col: Col, spec: SeriesSpec, rows: { x: string; value: string }[]) {
  if (spec.x.bucket !== "value") rows.reverse(); // newest N buckets, shown oldest first
  const choiceLabel = choiceLabels(col, spec.x.field);
  return rows.map((r) => ({ label: choiceLabel.get(r.x) ?? r.x, value: round2(r.value) }));
}

/** GROUP BY in the database. Returns one point per bucket. */
export async function chartSeries(tenantId: string, col: Col, cfg: ChartConfig, filters?: PageFilter[]): Promise<SeriesPoint[]> {
  const { rows } = await withTenant(tenantId, (tx) => tx.execute<{ x: string; value: string }>(seriesSql(tenantId, col, cfg, pageWhere(col, filters))));
  return seriesPoints(col, cfg, rows);
}

/**
 * A series for any new component: chartSeries with an order, a bucket limit (at most 90 date / 50 value buckets)
 * and a period. E.g. a leaderboard: x by a person field, order "value_desc", limit 10; a funnel: x by a stage
 * select, order "choice".
 */
export type SeriesQuery = SeriesSpec & { limit?: number; period?: Period };

export async function seriesData(tenantId: string, col: Col, q: SeriesQuery, filters?: PageFilter[]): Promise<SeriesPoint[]> {
  const where = sql`${periodSql(q.period)} ${pageWhere(col, filters)}`;
  const { rows } = await withTenant(tenantId, (tx) => tx.execute<{ x: string; value: string }>(seriesSql(tenantId, col, q, where, q.limit)));
  return seriesPoints(col, q, rows);
}

// ---- grouped (stacked) series --------------------------------------------------

export type GroupedSeriesQuery = SeriesQuery & {
  /** The field that splits each bucket into series (normally a select; any field works, its raw value is the key). */
  series: string;
  /** At most MAX_SERIES (6), counting "Other". */
  maxSeries?: number;
};

/**
 * GROUP BY x bucket and series field. The buckets kept are the same as seriesSql's (newest 90 dates, or the first 50
 * values in `order`); within them the largest series (by entry count, or by sum for a sum) are kept and the rest
 * become "Other", so at most 90 x 6 rows come back. Entries without a series value are their own series, "Not set"
 * (bucketLabel), never merged with "Other" or a real "Other" choice.
 */
function groupedSeriesSql(tenantId: string, col: Col, q: GroupedSeriesQuery, where: SQL) {
  const byDate = q.x.bucket !== "value";
  const limit = Math.min(q.limit ?? Infinity, byDate ? MAX_DATE_BUCKETS : MAX_VALUE_BUCKETS);
  const keep = Math.max(1, Math.min(q.maxSeries ?? MAX_SERIES, MAX_SERIES) - 1); // one slot is reserved for "Other"
  const y = q.y.field ? num(q.y.field) : sql`null::numeric`;
  const weight = q.y.aggregate === "sum" ? sql`abs(coalesce(sum(v), 0))` : sql`count(*)`;
  return sql`
    with base as (
      select ${bucketSql(col, q.x)} as x, coalesce(${fieldText(col, q.series)}, ${NONE_BUCKET}) as s, ${y} as v
      from records where ${inCollection(tenantId, col.id)} ${where}
    ),
    xs as (
      select x, ${aggSql(q.y.aggregate)} as value from base group by x order by ${bucketOrder(col, q)} limit ${limit}
    ),
    ranked as (
      select s, count(*) over () as n, row_number() over (order by ${weight} desc, s asc) as rn
      from base where x in (select x from xs) group by s
    ),
    top as (
      -- every series when they all fit (then no "Other"), else the largest ones
      select s from ranked where rn <= case when n <= ${keep + 1}::int then ${keep + 1}::int else ${keep}::int end
    )
    select x, case when s in (select s from top) then s else ${OTHER_SERIES} end as s, ${aggSql(q.y.aggregate)} as value
    from base where x in (select x from xs)
    group by 1, 2`;
}

export async function groupedSeries(tenantId: string, col: Col, q: GroupedSeriesQuery, filters?: PageFilter[]): Promise<GroupedSeries> {
  const where = sql`${periodSql(q.period)} ${pageWhere(col, filters)}`;
  const rows = await withTenant(tenantId, async (tx) => {
    // The buckets come from the same query as seriesData, so the x axis matches a plain chart of the same spec.
    const xs = await tx.execute<{ x: string; value: string }>(seriesSql(tenantId, col, q, where, q.limit));
    const cells = await tx.execute<{ x: string; s: string; value: string }>(groupedSeriesSql(tenantId, col, q, where));
    return { xs: xs.rows, cells: cells.rows };
  });
  const xs = rows.xs.map((r) => r.x);
  if (q.x.bucket !== "value") xs.reverse();
  const xLabel = choiceLabels(col, q.x.field);
  const sLabel = choiceLabels(col, q.series);
  const index = new Map(xs.map((x, i) => [x, i]));
  const bySeries = new Map<string, number[]>();
  const totals = new Map<string, number>();
  for (const c of rows.cells) {
    const i = index.get(c.x);
    if (i === undefined) continue;
    if (!bySeries.has(c.s)) bySeries.set(c.s, Array<number>(xs.length).fill(0));
    bySeries.get(c.s)![i] = round2(c.value);
    totals.set(c.s, (totals.get(c.s) ?? 0) + Math.abs(Number(c.value)));
  }
  const choiceOrder = [...sLabel.keys()];
  const rank = (k: string) => (k === OTHER_SERIES ? Infinity : choiceOrder.includes(k) ? choiceOrder.indexOf(k) : choiceOrder.length);
  const keys = [...bySeries.keys()].sort((a, b) => rank(a) - rank(b) || (totals.get(b) ?? 0) - (totals.get(a) ?? 0) || a.localeCompare(b));
  return {
    labels: xs.map((x) => xLabel.get(x) ?? x),
    series: keys.map((k) => ({ key: k, label: k === OTHER_SERIES ? "Other" : (sLabel.get(k) ?? bucketLabel(k)), values: bySeries.get(k)! })),
  };
}

// ---- table -------------------------------------------------------------------

/** Opaque to the client. `s` = last seq, `o` = last occurred_at (full precision text), `n` = offset. */
type Cursor = { s?: number; o?: string; n?: number };

const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString("base64url");

function decodeCursor(raw: string | null | undefined): Cursor {
  if (!raw) return {};
  try {
    const c = JSON.parse(Buffer.from(raw, "base64url").toString()) as Cursor;
    // Checked, not just typed: a tampered value is dropped instead of failing the query's casts.
    return {
      s: isSeq(c.s) ? c.s : undefined,
      o: isTimestampText(c.o) ? c.o : undefined,
      n: Number.isSafeInteger(c.n) && c.n! >= 0 ? c.n : undefined,
    };
  } catch {
    return {};
  }
}

/** A Data table's order: its `data.sort`, every key in turn, as tableModel (templates/data-view.ts) sorts what it draws. */
export type DataOrder = TableData["sort"];

/**
 * A page's order: newest first by entry number, by a field (the collection's date field pages by keyset), a Data
 * table's `keys`, or newest added first (`added`: by created_at, which a row keeps when it moves to another table).
 */
type PageSort = { field: string; direction?: "asc" | "desc" } | { keys: DataOrder } | { added: true } | undefined;

/**
 * A Data order as SQL, each key read as tableModel's sortValue reads it, so a page loaded later never lands among the
 * rows the apps already drew: the entry number; a yes or no as 1 or 0 (never set is no); a number; else the stored
 * words, byte by byte as the apps compare them. An empty value goes last whichever way, and ties newest first.
 */
function dataOrderSql(col: Col, keys: DataOrder): SQL {
  const parts = keys.map(({ by, dir }) => {
    const d = dir === "desc" ? sql`desc` : sql`asc`;
    if (by === "entry") return sql`seq ${d}`;
    const type = col.fields.find((f) => f.key === by)?.type;
    if (type === "boolean") return sql`${yesSql(by)}::int ${d}`;
    const value = type === "number" || type === "currency" ? num(by) : sql`nullif(${text(by)}, '') collate "C"`;
    return sql`${value} ${d} nulls last`;
  });
  return sql.join([...parts, sql`seq desc`], sql`, `);
}

/**
 * The keyset a Data order is, when one can page it: none of its keys (newest entry first), the newest entry first, or
 * the collection's date field with nothing or the entry after it in the same direction (Spending, Money in). A keyset
 * never repeats or skips a row added while someone scrolls. Null for any other order, which pages by offset
 * (dataOrderSql). A rule about the order's shape: Expenses' tables keep their keysets.
 */
function keysetOf(col: Col, order: DataOrder): { sort: PageSort } | null {
  const [first, second, ...rest] = order;
  if (!first) return { sort: undefined };
  if (rest.length) return null;
  if (first.by === "entry") return first.dir === "desc" && !second ? { sort: undefined } : null;
  if (first.by !== col.dateFieldKey || (second && (second.by !== "entry" || second.dir !== first.dir))) return null;
  return { sort: { field: first.by, direction: first.dir } };
}

/**
 * One page of a collection's rows matching `where` (an `and ...` fragment), with its cursor. Shared by table
 * components (tablePage) and the MCP query tool (entryPage), so both page the same way:
 *  - no sort: newest first by entry number; keyset on (collection_id, seq).
 *  - sorted by the collection's date field: keyset on (collection_id, occurred_at, seq).
 *    Both read exactly one page from an index, however deep the page is.
 *  - sorted by any other field, or by a Data table's keys no keyset expresses (dataOrderSql): ordered by the JSON
 *    values inside this collection's rows and paged by offset. Bounded by the collection, not by the whole records
 *    table.
 *  - newest added first (`added`): by created_at, then the entry number, paged by offset, bounded by the collection.
 */
async function pageRows(tenantId: string, col: Col, sort: PageSort, size: number, cursor: string | null | undefined, extra: SQL) {
  const c = decodeCursor(cursor);
  let where = sql`${inCollection(tenantId, col.id)} ${extra}`;
  let order: SQL;
  let offset = sql``;
  const mode = !sort ? "seq" : "keys" in sort ? "keys" : "added" in sort ? "added" : sort.field === col.dateFieldKey ? "date" : "field";

  if (!sort) {
    if (c.s != null) where = sql`${where} and seq < ${c.s}`;
    order = sql`seq desc`;
  } else if ("added" in sort) {
    order = sql`created_at desc, seq desc`;
    if (c.n) offset = sql`offset ${c.n}`;
  } else if ("keys" in sort) {
    order = dataOrderSql(col, sort.keys);
    if (c.n) offset = sql`offset ${c.n}`;
  } else {
    const desc = (sort.direction ?? "desc") === "desc";
    const dir = desc ? sql`desc` : sql`asc`;
    if (mode === "date") {
      if (c.o != null && c.s != null) where = sql`${where} and (occurred_at, seq) ${desc ? sql`<` : sql`>`} (${c.o}::timestamptz, ${c.s})`;
      order = sql`occurred_at ${dir}, seq ${dir}`;
    } else {
      const field = col.fields.find((f) => f.key === sort.field);
      const expr = field && (field.type === "number" || field.type === "currency") ? num(field.key) : fieldText(col, sort.field);
      order = sql`${expr} ${dir} nulls last, seq desc`;
      if (c.n) offset = sql`offset ${c.n}`;
    }
  }

  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<TableRow & { oc: string; occurred_at: Date; created_at: Date; updated_at: Date }>(sql`
      select id, seq, data, source, occurred_at::text as oc, occurred_at, created_at, updated_at
      from records where ${where} order by ${order} limit ${size + 1} ${offset}`),
  );
  const page = rows.slice(0, size);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length <= size || !last
      ? null
      : encodeCursor(mode === "seq" ? { s: last.seq } : mode === "date" ? { o: last.oc, s: last.seq } : { n: (c.n ?? 0) + size });
  return { rows: page, nextCursor };
}

/** A stored day ("2026-11-15", or a moment that starts with one) as to_char words, from the value itself, never occurred_at. */
const dayText = (key: string, format: string) => sql`to_char(record_ts(left(${text(key)}, 10)) at time zone ${APP_TZ}, ${format})`;

/**
 * A field's value in the words Data shows (shownCell in templates/data-view.ts), for `?q=`; null for what has none. A
 * date reads from the stored value, so an undated row is found by no day.
 */
function shownText(f: Col["fields"][number]): SQL | null {
  switch (f.type) {
    case "currency":
      return sql`case when ${num(f.key)} < 0 then '−' else '' end || to_char(abs(${num(f.key)}), 'FM999,999,990.00')`;
    case "number": {
      const unit = f.options.unit;
      return sql`${text(f.key)} || ${unit ? (unit === "%" ? unit : ` ${unit}`) : ""}::text`;
    }
    case "date":
      return dayText(f.key, "FMDD Mon YYYY");
    case "boolean":
      return sql`case when ${yesSql(f.key)} then 'Yes' end`;
    case "text":
    case "datetime":
      return text(f.key);
    case "location":
      return placeText(f.key);
    default:
      return null;
  }
}

/** A When column's words (whenCell): "15 November, 8 pm", the time as clockTime (@storelah/shared/format) says it. */
function whenText(date: string, time: string | undefined): SQL {
  const day = dayText(date, "FMDD FMMonth");
  if (!time) return day;
  const t = text(time);
  const hour = sql`split_part(${t}, ':', 1)::int`;
  const minutes = sql`split_part(${t}, ':', 2)`;
  // A time that can't be on a clock ("06:86", from an older build) is no time: the day alone, as clockTime says it.
  const clock = sql`((${hour} + 11) % 12 + 1)::text || case when ${minutes} = '00' then '' else '.' || ${minutes} end || case when ${hour} < 12 then ' am' else ' pm' end`;
  return sql`${day} || case when coalesce(${t}, '') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9]$' then ', ' || ${clock} else '' end`;
}

/**
 * What `?q=` looks through: the words Data shows, by the table's `data.columns` when it has them (a When column's
 * words, "App" or "You" for Added by), else every field's.
 */
export type RowSearch = { q: string; columns?: DataColumns };
type DataColumns = TableData["columns"];

function searchWhere(col: Col, { q, columns }: RowSearch): SQL {
  const words = q.toLowerCase();
  const like = `%${words.replace(/[\\%_]/g, "\\$&")}%`;
  const tests: SQL[] = [];
  const shown = (f: Col["fields"][number], or?: string) => {
    if (f.type === "select") {
      // The column's `or` choice shows as an empty cell, as no value does (round 93, tableModel: Normal priority has no
      // label), so it is never found by its words.
      const hits = (f.options.choices ?? [])
        .filter((c) => c.value !== or && c.label.toLowerCase().includes(words))
        .map((c) => c.value);
      if (hits.length) tests.push(sql`${text(f.key)} in (${sql.join(hits.map((v) => sql`${v}`), sql`, `)})`);
      return;
    }
    const cell = shownText(f);
    if (cell) tests.push(sql`lower(${cell}) like ${like}`);
  };
  if (!columns) col.fields.forEach((f) => shown(f));
  for (const c of columns ?? []) {
    if ("field" in c) {
      const f = col.fields.find((x) => x.key === c.field);
      if (f) shown(f, c.or);
    } else if ("when" in c) tests.push(sql`lower(${whenText(c.when.date, c.when.time)}) like ${like}`);
    else if ("meta" in c) {
      if ("app".includes(words)) tests.push(sql`source = 'app'`);
      if ("you".includes(words)) tests.push(sql`source <> 'app'`);
    }
    // A computed column is the engine's, on a locked table the apps (and the web's Data page, apps.ts dataTablePage)
    // read whole and match themselves.
  }
  return tests.length ? sql`and (${sql.join(tests, sql` or `)})` : sql`and false`;
}

/**
 * What narrows a table's rows, all ANDed: a search, the page filters, and a range of days on the collection's own date
 * (occurred_at). The web's Data page sends all three (src/lib/data-query.ts); a component sends its filters only.
 */
export type RowsNarrow = { filters?: PageFilter[]; search?: RowSearch; range?: DayRange | null };

/**
 * A range on the collection's date, for an entry that has one: an undated row's occurred_at is when it was added, so
 * the stored day itself must be there too, or "This month" would list every to-do with no date.
 */
function datedIn(col: Col, range: DayRange | null | undefined): SQL {
  if (!range) return sql``;
  return col.dateFieldKey ? sql`${rangeSql(range)} and nullif(${text(col.dateFieldKey)}, '') is not null` : rangeSql(range);
}

function narrowWhere(col: Col, { filters, search, range }: RowsNarrow): SQL {
  return sql`${search ? searchWhere(col, search) : sql``} ${pageWhere(col, filters)} ${datedIn(col, range)}`;
}

/**
 * One page of a table component (pageRows, with the page filters), or of a search, which also says how many match. A
 * Data table's `order` (myDataConfig, or a column's order from the web's Data page) takes the place of the component's
 * `sort`: by its keyset when it is one (keysetOf), else by offset; `added` reads the newest added first. A search, the
 * filters and `range` narrow together.
 */
export async function tablePage(
  tenantId: string,
  col: Col,
  cfg: TableConfig & { order?: DataOrder | "added" },
  cursor?: string | null,
  filters?: PageFilter[],
  search?: RowSearch,
  range?: DayRange | null,
): Promise<TablePage & { matched?: number }> {
  const size = Math.min(cfg.limit ?? PAGE_SIZE, MAX_PAGE_SIZE);
  const where = narrowWhere(col, { filters, search, range });
  const order = cfg.order;
  const keyset = order && order !== "added" ? keysetOf(col, order) : null;
  const sort: PageSort = !order ? cfg.sort : order === "added" ? { added: true } : keyset ? keyset.sort : { keys: order };
  const { rows, nextCursor } = await pageRows(tenantId, col, sort, size, cursor, where);
  const matched = search && !cursor ? await boundedCount(tenantId, col.id, where) : undefined;
  return { ...(matched === undefined ? {} : { matched }), rows: rows.map(({ id, seq, data, source, created_at, updated_at }) => ({ id, seq, data, source, createdAt: new Date(created_at).toISOString(), updatedAt: new Date(updated_at).toISOString() })), nextCursor };
}

/** An exact count of a collection's rows matching `where`, bounded at MAX_ROWS_PER_TABLE rows scanned. */
async function boundedCount(tenantId: string, collectionId: string, where: SQL): Promise<number> {
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<{ n: number }>(sql`select count(*)::int as n from (select 1 from records where ${inCollection(tenantId, collectionId)} ${where} limit ${MAX_ROWS_PER_TABLE}) s`),
  );
  return rows[0]?.n ?? 0;
}

/**
 * How many entries a table shows. Unfiltered: the trigger-kept collections.record_count (one row read, no scan).
 * Filtered: an exact count, bounded at MAX_ROWS_PER_TABLE rows scanned (only a table from before the limit can hold
 * more, and its filtered count then reads as the cap).
 */
export async function countRecords(tenantId: string, collectionId: string, filters?: PageFilter[]): Promise<number> {
  const active = (filters ?? []).some((f) => f.collectionId === collectionId && f.values.length > 0);
  if (!active) {
    const { rows } = await withTenant(tenantId, (tx) => tx.execute<{ n: number }>(sql`select record_count as n from collections where tenant_id = ${tenantId}::uuid and id = ${collectionId}::uuid`));
    return rows[0]?.n ?? 0;
  }
  return boundedCount(tenantId, collectionId, pageWhere({ id: collectionId }, filters));
}

/**
 * How many entries a Data table shows under `narrow`: countRecords' kept record_count when nothing narrows it, else an
 * exact count over the same WHERE its pages read (narrowWhere), bounded the same way.
 */
export async function tableCount(tenantId: string, col: Col, narrow: RowsNarrow): Promise<number> {
  const active = !!narrow.search || !!narrow.range || (narrow.filters ?? []).some((f) => f.collectionId === col.id && f.values.length > 0);
  if (!active) return countRecords(tenantId, col.id);
  return boundedCount(tenantId, col.id, narrowWhere(col, narrow));
}

// ---- calendar and day buckets ------------------------------------------------

/** Clamps a DayRange to at most MAX_DAY_SPAN days, keeping its end. */
function clampDays(range: DayRange): DayRange {
  const earliest = addLocalDays(range.to, -MAX_DAY_SPAN);
  return { from: range.from < earliest ? earliest : range.from, to: range.to };
}

/**
 * Entries per local day of `dateField` within a range: one row per day that has any (at most MAX_DAY_SPAN). `value`
 * is the count, or the day's total of `sumField`; `titles` the two newest values of `titleField` (empty without one).
 */
function daysSql(tenantId: string, col: Col, dateField: string, range: DayRange, opts: { sumField?: string; titleField?: string }, where: SQL) {
  const when = ts(col, dateField);
  return sql`
    select day, count(*)::int as count, ${opts.sumField ? sql`coalesce(sum(amount), 0)::float8` : sql`count(*)::int`} as value,
      ${opts.titleField ? sql`jsonb_path_query_array(jsonb_agg(title order by seq desc), '$[0 to 1]')` : sql`'[]'::jsonb`} as titles
    from (
      select to_char(${when} at time zone ${APP_TZ}, 'YYYY-MM-DD') as day, ${opts.titleField ? json(opts.titleField) : sql`null`} as title, seq,
        ${opts.sumField ? num(opts.sumField) : sql`null`} as amount
      from records
      where ${inCollection(tenantId, col.id)} ${rangeSql(range, when)}
        and ${text(dateField)} is not null ${where}
    ) s
    group by day`;
}

/** One month, already grouped by day: at most 31 rows, each with a count, its heat value and its two newest titles. */
export async function calendarMonth(tenantId: string, col: Col, cfg: CalendarConfig, month: string, filters?: PageFilter[]): Promise<CalendarDay[]> {
  const [y, m] = month.split("-").map(Number);
  const range = { from: `${month}-01`, to: `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01` };
  const heatSum = cfg.style === "heatmap" && cfg.heat?.aggregate === "sum" ? cfg.heat.field : undefined;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<CalendarDay>(daysSql(tenantId, col, cfg.dateField, range, { sumField: heatSum, titleField: cfg.titleField }, pageWhere(col, filters))),
  );
  return rows;
}

/**
 * Per local day count (or sum of `field`) of entries by `dateField`, over any range of up to MAX_DAY_SPAN (400)
 * days; a longer range keeps its last 400 days. Only days with entries come back, unordered: fill the gaps when
 * drawing. For a year heatmap: { from: addLocalDays(localToday(), -364), to: addLocalDays(localToday(), 1) }.
 */
export async function dayBuckets(
  tenantId: string,
  col: Col,
  opts: { dateField: string; range: DayRange; aggregate: "count" | "sum"; field?: string },
  filters?: PageFilter[],
): Promise<DayBucket[]> {
  const sumField = opts.aggregate === "sum" ? opts.field : undefined;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<CalendarDay>(daysSql(tenantId, col, opts.dateField, clampDays(opts.range), { sumField }, pageWhere(col, filters))),
  );
  return rows.map(({ day, count, value }) => ({ day, count, value: round2(value) }));
}

/**
 * Entries by local weekday x hour of a datetime field: at most 168 rows, only the cells that have entries.
 * `weekday` is ISO (1 Monday .. 7 Sunday), `hour` 0..23. `value` is the count, or the sum of `field`. Without a
 * range, all time. (A date-only field puts everything at hour 0.)
 */
export async function weekdayHourBuckets(
  tenantId: string,
  col: Col,
  opts: { dateField: string; aggregate: "count" | "sum"; field?: string; range?: DayRange },
  filters?: PageFilter[],
): Promise<WeekdayHourBucket[]> {
  const when = ts(col, opts.dateField);
  const local = sql`(${when} at time zone ${APP_TZ})`;
  const v = opts.aggregate === "sum" && opts.field ? num(opts.field) : sql`null::numeric`;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<{ weekday: number; hour: number; count: number; value: string }>(sql`
      select weekday, hour, count(*)::int as count, ${opts.aggregate === "sum" ? sql`coalesce(sum(v), 0)` : sql`count(*)`} as value
      from (
        select extract(isodow from ${local})::int as weekday, extract(hour from ${local})::int as hour, ${v} as v
        from records
        where ${inCollection(tenantId, col.id)} and ${when} is not null ${opts.range ? rangeSql(clampDays(opts.range), when) : sql``} ${pageWhere(col, filters)}
      ) s
      group by weekday, hour`),
  );
  return rows.map((r) => ({ weekday: r.weekday, hour: r.hour, count: r.count, value: round2(r.value) }));
}

/**
 * Runs of consecutive local days with at least one entry (by `dateField`, default the collection's date), or,
 * with `field` and `min`, days whose total of `field` reaches `min`. Looks back `windowDays` (at most and by
 * default MAX_DAY_SPAN) from today; entries dated after today do not count. Gaps-and-islands in SQL: one row back.
 */
export async function streakDays(
  tenantId: string,
  col: Col,
  opts: { dateField?: string; field?: string; min?: number; windowDays?: number } = {},
  filters?: PageFilter[],
): Promise<Streak> {
  const today = localToday();
  const span = Math.max(1, Math.min(opts.windowDays ?? MAX_DAY_SPAN, MAX_DAY_SPAN));
  const range = { from: addLocalDays(today, 1 - span), to: addLocalDays(today, 1) };
  const dateField = opts.dateField ?? col.dateFieldKey;
  const when = dateField ? ts(col, dateField) : sql`occurred_at`;
  const threshold = opts.field && opts.min != null ? sql`having coalesce(sum(${num(opts.field)}), 0) >= ${opts.min}::numeric` : sql``;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<{ current: number; best: number; last_day: string | null }>(sql`
      with d as (
        select (${when} at time zone ${APP_TZ})::date as day
        from records
        where ${inCollection(tenantId, col.id)} and ${when} is not null ${rangeSql(range, when)} ${pageWhere(col, filters)}
        group by 1 ${threshold}
      ),
      runs as (
        select max(day) as stop, count(*)::int as len
        from (select day, day - (row_number() over (order by day))::int as grp from d) g
        group by grp
      )
      select coalesce(max(len), 0)::int as best,
        coalesce(max(len) filter (where stop >= ${today}::date - 1), 0)::int as current,
        to_char(max(stop), 'YYYY-MM-DD') as last_day
      from runs`),
  );
  const r = rows[0];
  return { current: r?.current ?? 0, best: r?.best ?? 0, lastDay: r?.last_day ?? null };
}

// ---- widgets: a total over any date, to-dos, best values, related counts ------

/**
 * One aggregate (count, sum or max of `field`) over the entries whose `dateField` (default the collection's date) falls
 * in `range` (null: all of them). summaryValue's twin for a widget that dates by another field (to-dos done this week
 * by `done_at`) or over a range that is not a period. One row back.
 */
export async function rangeValue(
  tenantId: string,
  col: Col,
  opts: { aggregate: "count" | "sum" | "max"; field?: string; dateField?: string; range: DayRange | null },
  filters?: PageFilter[],
): Promise<number> {
  const when = opts.dateField ? ts(col, opts.dateField) : sql`occurred_at`;
  const where = sql`${rangeSql(opts.range, when)} ${pageWhere(col, filters)}`;
  const { rows } = await withTenant(tenantId, (tx) => tx.execute<AggregateRow>(aggregateSql(tenantId, col, opts.field, where)));
  return round2(rows[0]?.[opts.aggregate]);
}

/** Most open to-dos itemRows returns, and most done ones. */
export const MAX_OPEN_ITEMS = 50;
export const MAX_DONE_ITEMS = 20;

/**
 * A to-do list: the open entries (`doneField` not true), soonest due first and those without a due date last, and the
 * newest done ones (by `doneAtField`, else by entry number). `due` is the local day of `dueField` and `time` its local
 * HH:MM when it is a datetime (null without a due date: an entry's own date column falls back to when it was made, so
 * the value is read, not occurred_at); `doneAt` is `doneAtField`'s stored value (an ISO time, as written); `added` when
 * the entry was saved. `total` counts every open entry, not just those returned. Two bounded reads in one tenant
 * transaction. `dueBefore` (a local day) keeps the open ones due before it (a list of today's, the overdue ones rolled
 * in); `addedBefore` (a local day) those saved before it, longest waiting first.
 */
export async function itemRows(
  tenantId: string,
  col: Col,
  opts: {
    titleField: string;
    dueField: string;
    doneField: string;
    doneAtField?: string;
    open?: number;
    done?: number;
    dueBefore?: string | null;
    addedBefore?: string | null;
  },
  filters?: PageFilter[],
): Promise<{ items: ItemRow[]; total: number; any: boolean }> {
  const hasDue = sql`coalesce(${text(opts.dueField)}, '') <> ''`;
  const dueLocal = sql`(${ts(col, opts.dueField)} at time zone ${APP_TZ})`;
  const datetime = col.fields.find((f) => f.key === opts.dueField)?.type === "datetime";
  const isDone = yesSql(opts.doneField);
  const select = sql`
    select id, ${json(opts.titleField)} as title,
      case when ${hasDue} then to_char(${dueLocal}, 'YYYY-MM-DD') end as due,
      ${datetime ? sql`case when ${hasDue} then to_char(${dueLocal}, 'HH24:MI') end` : sql`null`} as time,
      ${opts.doneAtField ? sql`nullif(${text(opts.doneAtField)}, '')` : sql`null`} as done_at, created_at`;
  const scope = sql`${inCollection(tenantId, col.id)} ${pageWhere(col, filters)}`;
  const dueBy = opts.dueBefore ? sql`and ${hasDue} and ${ts(col, opts.dueField)} < ${dayStart(opts.dueBefore).toISOString()}::timestamptz` : sql``;
  const addedBy = opts.addedBefore ? sql`and created_at < ${dayStart(opts.addedBefore).toISOString()}::timestamptz` : sql``;
  const openLimit = Math.max(0, Math.min(opts.open ?? MAX_OPEN_ITEMS, MAX_OPEN_ITEMS));
  const doneLimit = Math.max(0, Math.min(opts.done ?? MAX_DONE_ITEMS, MAX_DONE_ITEMS));
  type Row = { id: string; title: unknown; due: string | null; time: string | null; done_at: string | null; created_at: Date };
  const { open, done, total, any } = await withTenant(tenantId, async (tx) => {
    const open = await tx.execute<Row & { total: number }>(sql`
      ${select}, count(*) over ()::int as total
      from records where ${scope} and not ${isDone} ${dueBy} ${addedBy}
      order by ${opts.addedBefore ? sql`created_at asc,` : sql``} case when ${hasDue} then ${ts(col, opts.dueField)} end asc nulls last, seq asc
      limit ${Math.max(1, openLimit)}`);
    const done = doneLimit
      ? await tx.execute<Row>(sql`
          ${select} from records where ${scope} and ${isDone}
          order by ${opts.doneAtField ? sql`${ts(col, opts.doneAtField)} desc nulls last,` : sql``} seq desc
          limit ${doneLimit}`)
      : { rows: [] as Row[] };
    const total = open.rows[0]?.total ?? 0;
    // Whether the table has any to-do, open or done: known from the rows already read unless both came back empty.
    const any =
      total > 0 ||
      done.rows.length > 0 ||
      (
        await tx.execute<{ any: boolean }>(sql`select exists (select 1 from records where ${scope}) as any`)
      ).rows[0]?.any === true;
    return { open: openLimit ? open.rows : [], done: done.rows, total, any };
  });
  const item = (r: Row, isDoneRow: boolean): ItemRow => ({
    id: r.id,
    title: r.title,
    due: r.due,
    time: r.time,
    done: isDoneRow,
    doneAt: r.done_at,
    added: new Date(r.created_at).toISOString(),
  });
  return { items: [...open.map((r) => item(r, false)), ...done.map((r) => item(r, true))], total, any };
}

/**
 * A group_share widget's groups over `range` (by `dateField`, default the collection's date; null: all time): per value
 * of `groupBy`, the aggregate of `field`, how many entries it holds and the local day of its latest one up to today. A
 * text group is matched without case or surrounding spaces ("teh tarik" and "Teh Tarik " are one) and shown as it was
 * last written; a select by its stored value, shown by its choice label; no value is "(none)", as a series names it.
 * Largest first, or most entries first (`order: "count"`, then largest), at most MAX_VALUE_BUCKETS (50). One read.
 */
export async function groupStats(
  tenantId: string,
  col: Col,
  opts: { groupBy: string; aggregate: "sum" | "count" | "max"; field?: string; dateField?: string; range: DayRange | null; order?: "value" | "count" },
  filters?: PageFilter[],
): Promise<GroupPoint[]> {
  const when = opts.dateField ? ts(col, opts.dateField) : sql`occurred_at`;
  const g = sql`coalesce(nullif(btrim(${bucketValueSql(col, opts.groupBy)}), ''), '(none)')`;
  const isText = col.fields.find((f) => f.key === opts.groupBy)?.type !== "select";
  const v = opts.field ? num(opts.field) : sql`null::numeric`;
  const tomorrow = dayStart(addLocalDays(localToday(), 1)).toISOString();
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<{ label: string; value: string; count: number; last: string | null }>(sql`
      select (array_agg(g order by seq desc))[1] as label, ${aggSql(opts.aggregate)} as value, count(*)::int as count,
        to_char(max(w at time zone ${APP_TZ}) filter (where w < ${tomorrow}::timestamptz), 'YYYY-MM-DD') as last
      from (
        select ${g} as g, ${isText ? sql`lower(${g})` : g} as k, ${v} as v, seq, ${when} as w
        from records where ${inCollection(tenantId, col.id)} ${rangeSql(opts.range, when)} ${pageWhere(col, filters)}
      ) s
      group by k
      order by ${opts.order === "count" ? sql`count(*) desc,` : sql``} ${aggSql(opts.aggregate)} desc, k asc
      limit ${MAX_VALUE_BUCKETS}`),
  );
  const labels = choiceLabels(col, opts.groupBy);
  return rows.map((r) => ({ label: labels.get(r.label) ?? r.label, value: round2(r.value), count: r.count, last: r.last ?? null }));
}

/** Most lines progressRows returns: the groups a progress card's chooser offers. */
export const MAX_PROGRESS_LINES = 5;

/**
 * A progress widget's lines over `range` (by `dateField`, default the collection's date): the groups of `groupBy` with
 * the most entries that hold a value of `field` (any entry for a count), most first (then by key), each its aggregate per
 * week (the local Monday), oldest first, with `detailField`'s value from the entry that set the week's max (the most
 * of it on a tie, then the latest: the heaviest set's reps). Groups matched as groupMaxRows matches them, shown as last
 * written. One read, at most MAX_PROGRESS_LINES groups of at most 52 weeks.
 */
export async function progressRows(
  tenantId: string,
  col: Col,
  opts: { groupBy: string; aggregate: "sum" | "count" | "max"; field?: string; detailField?: string; dateField?: string; range: DayRange },
  filters?: PageFilter[],
): Promise<ProgressLine[]> {
  const when = opts.dateField ? ts(col, opts.dateField) : sql`occurred_at`;
  const g = bucketValueSql(col, opts.groupBy);
  const isText = col.fields.find((f) => f.key === opts.groupBy)?.type !== "select";
  const v = opts.field ? num(opts.field) : sql`null::numeric`;
  const d = opts.detailField ? num(opts.detailField) : sql`null::numeric`;
  const valued = opts.aggregate === "count" ? sql`` : sql`and v is not null`;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<{ k: string; label: string; n: number; week: string; value: string; detail: string | null }>(sql`
      with base as (
        select btrim(${g}) as g, ${isText ? sql`lower(btrim(${g}))` : sql`btrim(${g})`} as k, ${v} as v, ${d} as d, seq,
          to_char(date_trunc('week', ${when} at time zone ${APP_TZ}), 'YYYY-MM-DD') as week
        from records
        where ${inCollection(tenantId, col.id)} and ${when} is not null ${rangeSql(clampDays(opts.range), when)} ${pageWhere(col, filters)}
      ),
      kept as (select * from base where coalesce(g, '') <> '' ${valued}),
      top as (
        select k, (array_agg(g order by seq desc))[1] as label, count(*)::int as n
        from kept group by k order by n desc, k asc limit ${MAX_PROGRESS_LINES}
      )
      select top.k, top.label, top.n, kept.week, ${aggSql(opts.aggregate)} as value,
        (array_agg(kept.d order by kept.v desc nulls last, kept.d desc nulls last, kept.seq desc))[1] as detail
      from kept join top using (k)
      group by top.k, top.label, top.n, kept.week
      order by top.n desc, top.k asc, kept.week asc`),
  );
  const labels = choiceLabels(col, opts.groupBy);
  const lines = new Map<string, ProgressLine>();
  for (const r of rows) {
    const line = lines.get(r.k) ?? { group: labels.get(r.label) ?? r.label, count: r.n, points: [] };
    line.points.push({ week: r.week, value: round2(r.value), detail: opts.detailField && r.detail != null ? round2(r.detail) : null });
    lines.set(r.k, line);
  }
  return [...lines.values()];
}

/** Most groups groupMaxRows returns. */
export const MAX_TOP_VALUES = 20;

/**
 * Each group's best value: the max of `field` per value of `groupBy` (a lift's heaviest weight), highest first, with
 * the local day (by `dateField`, default the collection's date) it was first reached. A text group is matched without
 * case or surrounding spaces ("bench press" and "Bench Press " are one lift) and shown as it was last written; a select
 * by its choice label. Entries without a group or a number, or dated after today, are left out. At most `limit` (MAX_TOP_VALUES) groups.
 */
export async function groupMaxRows(
  tenantId: string,
  col: Col,
  opts: { groupBy: string; field: string; dateField?: string; limit?: number },
  filters?: PageFilter[],
): Promise<TopValue[]> {
  const g = bucketValueSql(col, opts.groupBy);
  const when = opts.dateField ? ts(col, opts.dateField) : sql`occurred_at`;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<{ label: string; value: string; day: string }>(sql`
      select label, value, day from (
        select k, first_value(g) over (partition by k order by seq desc) as label, v as value, day,
          row_number() over (partition by k order by v desc, day asc nulls last, seq asc) as rn
        from (
          select btrim(${g}) as g, lower(btrim(${g})) as k, ${num(opts.field)} as v, seq,
            to_char(${when} at time zone ${APP_TZ}, 'YYYY-MM-DD') as day
          from records where ${inCollection(tenantId, col.id)} and ${when} < ${dayStart(addLocalDays(localToday(), 1)).toISOString()}::timestamptz ${pageWhere(col, filters)}
        ) s
        where coalesce(g, '') <> '' and v is not null
      ) r
      where rn = 1
      order by value desc, k asc
      limit ${Math.max(1, Math.min(opts.limit ?? MAX_TOP_VALUES, MAX_TOP_VALUES))}`),
  );
  const labels = choiceLabels(col, opts.groupBy);
  return rows.map((r) => ({ group: labels.get(r.label) ?? r.label, value: round2(r.value), day: r.day ?? "" }));
}

/**
 * How many entries of a collection fall on each of `days` (local YYYY-MM-DD, by `dateField`, default its date field):
 * "5 exercises" beside a workout of that day. Days with none are left out. One read grouped by local day and kept to
 * exactly those days (however far apart: no span is clamped), bounded by the first and last for the date index.
 */
export async function relatedDayCounts(
  tenantId: string,
  col: Col,
  opts: { days: string[]; dateField?: string },
  filters?: PageFilter[],
): Promise<Record<string, number>> {
  const dateField = opts.dateField ?? col.dateFieldKey;
  const days = [...new Set(opts.days)].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (!dateField || days.length === 0) return {};
  const when = ts(col, dateField);
  const day = sql`to_char(${when} at time zone ${APP_TZ}, 'YYYY-MM-DD')`;
  const range = { from: days[0], to: addLocalDays(days[days.length - 1], 1) };
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<{ day: string; count: number }>(sql`
      select ${day} as day, count(*)::int as count
      from records
      where ${inCollection(tenantId, col.id)} ${rangeSql(range, when)}
        and ${text(dateField)} is not null ${pageWhere(col, filters)}
        and ${day} in (${sql.join(days.map((d) => sql`${d}`), sql`, `)})
      group by 1`),
  );
  return Object.fromEntries(rows.filter((r) => r.count > 0).map((r) => [r.day, r.count]));
}

// ---- lists: upcoming, kanban -------------------------------------------------

type UpcomingOpts = { dateField: string; titleField: string; statusField?: string; doneValue?: string; overdueDays?: number };

/**
 * The upcoming read: entries dated from `overdueDays` days ago onwards that are not done, soonest first (by the date,
 * then the entry number, so the order is total). `after` (an entry id of this collection) starts after that entry's
 * place in the order: a keyset, so marking an entry done between pages skips nothing.
 */
async function upcomingSelect(tenantId: string, col: Col, opts: UpcomingOpts, limit: number, filters?: PageFilter[], after?: string): Promise<UpcomingRow[]> {
  const today = localToday();
  const when = ts(col, opts.dateField);
  const local = sql`(${when} at time zone ${APP_TZ})`;
  const datetime = col.fields.find((f) => f.key === opts.dateField)?.type === "datetime";
  const from = addLocalDays(today, -Math.max(0, Math.min(opts.overdueDays ?? 0, MAX_DAY_SPAN)));
  const notDone = opts.statusField && opts.doneValue != null ? sql`and ${text(opts.statusField)} is distinct from ${opts.doneValue}` : sql``;
  // The subquery's unqualified columns are its own row's (the entry paged after), in this tenant's collection only.
  const past = after ? sql`and (${when}, seq) > (select ${when}, seq from records where ${inCollection(tenantId, col.id)} and id = ${after}::uuid)` : sql``;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<UpcomingRow>(sql`
      select id, ${json(opts.titleField)} as title, to_char(${local}, 'YYYY-MM-DD') as date,
        ${datetime ? sql`to_char(${local}, 'HH24:MI')` : sql`null`} as time,
        ${opts.statusField ? text(opts.statusField) : sql`null`} as status,
        ${local}::date < ${today}::date as overdue,
        count(*) over ()::int as total
      from records
      where ${inCollection(tenantId, col.id)} and ${when} >= ${dayStart(from).toISOString()}::timestamptz ${notDone} ${pageWhere(col, filters)} ${past}
      order by ${when} asc, seq asc
      limit ${limit}`),
  );
  return rows;
}

/**
 * Entries dated from `overdueDays` days ago onwards, soonest first: bills due, upcoming sessions, open tasks.
 * With `statusField` and `doneValue`, entries whose status equals doneValue are left out (so paid bills vanish,
 * unpaid ones stay as overdue). At most MAX_UPCOMING (20); each row also carries how many entries match in all (`total`).
 */
export async function upcomingRows(
  tenantId: string,
  col: Col,
  opts: UpcomingOpts & { limit?: number },
  filters?: PageFilter[],
): Promise<UpcomingRow[]> {
  return upcomingSelect(tenantId, col, opts, Math.max(1, Math.min(opts.limit ?? 10, MAX_UPCOMING)), filters);
}

/**
 * The same entries in the same order as upcomingRows, a page of PAGE_SIZE at a time after the entry `after` (from the
 * start without one), for a list that keeps going past the card's limit (Home's to-do list on the phone). Each row's
 * `total` counts what is left from this page on. `nextCursor` is the page's last entry id, or null at the end. An
 * `after` that is not an entry of this collection gives an empty page.
 */
export async function upcomingPage(tenantId: string, col: Col, opts: UpcomingOpts, after?: string | null): Promise<{ rows: UpcomingRow[]; nextCursor: string | null }> {
  const rows = await upcomingSelect(tenantId, col, opts, PAGE_SIZE + 1, undefined, after ?? undefined);
  const page = rows.slice(0, PAGE_SIZE);
  return { rows: page, nextCursor: rows.length > PAGE_SIZE ? (page.at(-1)?.id ?? null) : null };
}

/**
 * A kanban board: entries grouped by a select (or boolean) field, the first `perGroup` (at most MAX_PER_GROUP) of
 * each group plus each group's full count. Groups in choice order, including empty choices; values that are not a
 * choice follow, then "(none)". Rows newest first, or soonest first by the collection's date with order "date_asc".
 * At most MAX_GROUPS groups x MAX_PER_GROUP rows.
 */
export async function groupedRows(
  tenantId: string,
  col: Col,
  opts: { groupField: string; perGroup?: number; order?: "newest" | "date_asc" },
  filters?: PageFilter[],
): Promise<RowGroup[]> {
  const per = Math.max(1, Math.min(opts.perGroup ?? 5, MAX_PER_GROUP));
  const g = bucketValueSql(col, opts.groupField);
  const order = opts.order === "date_asc" ? sql`occurred_at asc, seq asc` : sql`seq desc`;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<{ g: string | null; n: number; id: string; seq: number; data: Record<string, unknown> }>(sql`
      select g, n, id, seq, data from (
        select ${g} as g, count(*) over (partition by ${g})::int as n,
          row_number() over (partition by ${g} order by ${order}) as rn,
          dense_rank() over (order by ${choicePosition(col, opts.groupField, g)} asc nulls last, ${g} asc nulls last) as gr,
          id, seq, data
        from records where ${inCollection(tenantId, col.id)} ${pageWhere(col, filters)}
      ) s
      where rn <= ${per} and gr <= ${MAX_GROUPS}
      order by gr, rn`),
  );
  const field = col.fields.find((f) => f.key === opts.groupField);
  const labels = choiceLabels(col, opts.groupField);
  const groups = new Map<string | null, RowGroup>();
  // Every choice is a column, even with nothing in it yet.
  for (const [value, label] of labels) groups.set(value, { value, label, count: 0, rows: [] });
  for (const r of rows) {
    if (!groups.has(r.g)) {
      const label = r.g === null ? NONE_LABEL : field?.type === "boolean" ? (r.g === "true" ? "Yes" : "No") : r.g;
      groups.set(r.g, { value: r.g, label, count: 0, rows: [] });
    }
    const group = groups.get(r.g)!;
    group.count = r.n;
    group.rows.push({ id: r.id, seq: r.seq, data: r.data });
  }
  return [...groups.values()].slice(0, MAX_GROUPS);
}

// ---- custom component -------------------------------------------------------

/**
 * A date or date-time compared with a value. A day-only value ("2026-10-05") means that whole local day: record_ts
 * reads it as its midnight, so on a date-time `lte` and `<=` midnight would drop the day itself, `gt` would keep the
 * rest of it, and `eq` would match only 00:00. So the day's bounds are used: eq is [day, next day), lte is < next day,
 * gt is >= next day, gte and lt start at the day's midnight. A full time compares as it is. Custom views (customData)
 * and MCP conditions both come through here.
 */
function datedSql(when: SQL, op: "eq" | "neq" | "gt" | "gte" | "lt" | "lte", v: string): SQL {
  const dayShaped = /^\d{4}-\d{2}-\d{2}$/.test(v);
  // A day that does not exist ("2026-13-01") matches nothing, as record_ts's NULL always made it (and every op).
  if (dayShaped && !isDay(v)) return sql`false`;
  const day = dayShaped ? v : null;
  if (!day) {
    const cmp = { eq: sql`=`, neq: sql`<>`, gt: sql`>`, gte: sql`>=`, lt: sql`<`, lte: sql`<=` }[op];
    return sql`${when} ${cmp} record_ts(${v})`;
  }
  const start = sql`record_ts(${day})`;
  // 9999-12-31 has no day after it with a four-digit year (record_ts would read it as nothing): its end is infinity.
  const after = addLocalDays(day, 1);
  const next = /^\d{4}-\d{2}-\d{2}$/.test(after) ? sql`record_ts(${after})` : sql`'infinity'::timestamptz`;
  switch (op) {
    case "eq":
      return sql`(${when} >= ${start} and ${when} < ${next})`;
    case "neq":
      return sql`not (${when} >= ${start} and ${when} < ${next})`;
    case "gt":
      return sql`${when} >= ${next}`;
    case "gte":
      return sql`${when} >= ${start}`;
    case "lt":
      return sql`${when} < ${start}`;
    case "lte":
      return sql`${when} < ${next}`;
  }
}

/**
 * One filter as a WHERE fragment. Numbers compare as numbers, dates as timestamps, a yes or no as isYes reads it (never
 * set is no, so `done eq false` and `done neq true` agree), everything else as text; values are bound.
 */
function filterSql(col: Col, f: CustomFilter): SQL {
  const field = col.fields.find((x) => x.key === f.field);
  // A place compares by its words only, never its stored JSON (which holds the coordinates); one stored as plain text
  // (older values) by that text.
  const words = field?.type === "location" ? placeText(f.field) : text(f.field);
  if (f.op === "is_empty") return sql`coalesce(${words}, '') = ''`;
  if (f.op === "not_empty") return sql`coalesce(${words}, '') <> ''`;
  const v = f.value ?? "";
  if (f.op === "contains") return sql`${words} ilike ${`%${String(v).replace(/[%_\\]/g, (c) => `\\${c}`)}%`}`;
  const cmp = { eq: sql`=`, neq: sql`<>`, gt: sql`>`, gte: sql`>=`, lt: sql`<`, lte: sql`<=` }[f.op];
  if (field?.type === "location") return f.op === "neq" ? sql`${words} is distinct from ${String(v)}` : sql`${words} ${cmp} ${String(v)}`;
  const numeric = field && (field.type === "number" || field.type === "currency");
  const dated = field && (field.type === "date" || field.type === "datetime");
  if (numeric) return sql`${num(f.field)} ${cmp} ${Number(v)}::numeric`;
  if (dated) return datedSql(ts(col, f.field), f.op as "eq" | "neq" | "gt" | "gte" | "lt" | "lte", String(v));
  if (typeof v === "boolean") return sql`${yesSql(f.field)} = ${v === (f.op !== "neq")}`;
  return f.op === "neq" ? sql`${text(f.field)} is distinct from ${String(v)}` : sql`${text(f.field)} ${cmp} ${String(v)}`;
}

/**
 * The named queries of a custom component (src/lib/registry/custom.ts), run in one tenant
 * transaction. Each is bounded like the built-in components: one aggregate row, at most 24
 * groups, at most 24 entries.
 */
export async function customData(tenantId: string, col: Col, queries: CustomQuery[], filters?: PageFilter[]): Promise<Record<string, CustomResult>> {
  const page = pageWhere(col, filters);
  return withTenant(tenantId, async (tx) => {
    const out: Record<string, CustomResult> = {};
    for (const q of queries) {
      const where = sql.join([periodSql(q.period), page, ...(q.filters ?? []).map((f) => sql`and ${filterSql(col, f)}`)], sql` `);
      if (q.kind === "value") {
        const { rows } = await tx.execute<AggregateRow>(aggregateSql(tenantId, col, q.field, where));
        out[q.name] = { kind: "value", value: round2(rows[0]?.[q.aggregate ?? "count"]) };
      } else if (q.kind === "series") {
        const spec: SeriesSpec = { x: q.groupBy!, y: { aggregate: q.aggregate ?? "count", field: q.field } };
        const { rows } = await tx.execute<{ x: string; value: string }>(seriesSql(tenantId, col, spec, where, q.limit ?? MAX_CUSTOM_ROWS));
        out[q.name] = { kind: "series", points: seriesPoints(col, spec, rows) };
      } else {
        const sortField = q.sort && col.fields.find((f) => f.key === q.sort!.field);
        const dir = q.sort?.direction === "asc" ? sql`asc` : sql`desc`;
        const order = !q.sort
          ? sql`seq desc`
          : q.sort.field === col.dateFieldKey
            ? sql`occurred_at ${dir}, seq desc`
            : sql`${sortField && (sortField.type === "number" || sortField.type === "currency") ? num(q.sort.field) : fieldText(col, q.sort.field)} ${dir} nulls last, seq desc`;
        const { rows } = await tx.execute<{ data: Record<string, unknown> }>(sql`
          select data from records where ${inCollection(tenantId, col.id)} ${where}
          order by ${order} limit ${Math.min(q.limit ?? 12, MAX_CUSTOM_ROWS)}`);
        out[q.name] = { kind: "rows", rows: rows.map((r) => r.data) };
      }
    }
    return out;
  });
}

// ---- blocks cards ------------------------------------------------------------------

/** A rows or days read's order: newest added first, or by its sort field (nulls last), then the one added first. */
function readOrder(col: Col, sort: ReadJob["read"]["sort"]): SQL {
  if (!sort) return sql`seq desc`;
  const dir = sort.direction === "asc" ? sql`asc` : sql`desc`;
  /** One field's order: the table's date by when it happened, else its value, empty ones last. */
  const by = (key: string): SQL => {
    if (key === col.dateFieldKey) return sql`occurred_at ${dir}`;
    const field = col.fields.find((f) => f.key === key);
    const value =
      field && (field.type === "number" || field.type === "currency")
        ? num(key)
        : field && (field.type === "date" || field.type === "datetime")
          ? ts(col, key)
          : fieldText(col, key);
    return sql`${value} ${dir} nulls last`;
  };
  // A second field orders the rows the first ties (To-do's day, then its time), before the entry number.
  return sort.then ? sql`${by(sort.field)}, ${by(sort.then)}, seq asc` : sql`${by(sort.field)}, seq asc`;
}

/**
 * A `blocks` card's reads (docs/architecture/template-foundation.md section 2, "Reads"): custom's value, series and
 * rows, and days, each of any table of the app and over an explicit day range on a date field (the table's own by
 * default), in one tenant transaction. A series also gives `.count` and `.sum` over all its groups, not over the 24 it
 * returns. A rows read gives each entry's id with its data, so a card can tick one off, and how many match. A days read
 * gives each local day with entries, with its count from SQL and its first `limit` (24) entries, over the plan's
 * bounded range. `from` null reads every day up to `to`, and `to` null every day from `from`.
 */
export async function blockReads(
  tenantId: string,
  jobs: readonly ReadJob[],
  tables: ReadonlyMap<string, Col>,
  filters?: PageFilter[],
): Promise<Record<string, BlockReadResult>> {
  if (jobs.length === 0) return {};
  return withTenant(tenantId, async (tx) => {
    const out: Record<string, BlockReadResult> = {};
    for (const job of jobs) {
      const col = tables.get(job.table);
      if (!col) throw new Error(`Unknown table ${job.table}`);
      const q = job.read;
      const dateKey = q.period?.field ?? col.dateFieldKey;
      const when = dateKey ? ts(col, dateKey) : sql`occurred_at`;
      const { from, to } = job.range ?? { from: null, to: null };
      const range = sql.join(
        [
          from ? sql`and ${when} >= ${dayStart(from).toISOString()}::timestamptz` : sql``,
          to ? sql`and ${when} < ${dayStart(to).toISOString()}::timestamptz` : sql``,
        ],
        sql` `,
      );
      const where = sql.join([range, pageWhere(col, filters), ...(q.filters ?? []).map((f) => sql`and ${filterSql(col, f as CustomFilter)}`)], sql` `);
      if (q.kind === "value") {
        const { rows } = await tx.execute<AggregateRow>(aggregateSql(tenantId, col, q.field, where));
        out[job.id] = { kind: "value", value: round2(rows[0]?.[q.aggregate ?? "count"]) };
      } else if (q.kind === "series") {
        const spec: SeriesSpec = { x: q.groupBy!, y: { aggregate: q.aggregate ?? "count", field: q.field } };
        const { rows } = await tx.execute<{ x: string; value: string }>(seriesSql(tenantId, col, spec, where, q.limit ?? MAX_CUSTOM_ROWS));
        const y = spec.y.field ? num(spec.y.field) : sql`null::numeric`;
        const { rows: all } = await tx.execute<{ count: number; sum: string }>(sql`
          select count(*)::int as count, coalesce(sum(value), 0) as sum from (
            select ${aggSql(spec.y.aggregate)} as value
            from (select ${bucketSql(col, spec.x)} as x, ${y} as v from records where ${inCollection(tenantId, col.id)} ${where}) s
            group by x) g`);
        out[job.id] = { kind: "series", points: seriesPoints(col, spec, rows), count: all[0]?.count ?? 0, sum: round2(all[0]?.sum) };
      } else if (q.kind === "rows") {
        const { rows } = await tx.execute<{ id: string; data: Record<string, unknown>; count: number }>(sql`
          select id, data, count(*) over ()::int as count from records where ${inCollection(tenantId, col.id)} ${where}
          order by ${readOrder(col, q.sort)} limit ${Math.min(q.limit ?? 12, MAX_CUSTOM_ROWS)}`);
        // How many match: the window's count on any row, or none when no row came back.
        out[job.id] = { kind: "rows", rows: rows.map((r) => ({ id: r.id, data: r.data })), count: rows[0]?.count ?? 0 };
      } else {
        const day = sql`to_char(${when} at time zone ${APP_TZ}, 'YYYY-MM-DD')`;
        const { rows } = await tx.execute<{ day: string; count: number; id: string; data: Record<string, unknown> }>(sql`
          select day, count, id, data from (
            select ${day} as day, count(*) over (partition by ${day})::int as count,
              row_number() over (partition by ${day} order by ${readOrder(col, q.sort)}) as rn, id, data
            from records where ${inCollection(tenantId, col.id)} ${where}
          ) s
          where rn <= ${Math.min(q.limit ?? MAX_CUSTOM_ROWS, MAX_CUSTOM_ROWS)}
          order by day, rn`);
        const days = new Map<string, { day: string; count: number; rows: BlockRow[] }>();
        for (const r of rows) {
          const day = days.get(r.day) ?? { day: r.day, count: r.count, rows: [] };
          day.rows.push({ id: r.id, data: r.data });
          days.set(r.day, day);
        }
        out[job.id] = { kind: "days", days: [...days.values()] };
      }
    }
    return out;
  });
}

// ---- entries for an AI client (MCP) -------------------------------------------

/** The operators a condition may use (src/lib/mcp/tools.ts says which apply to which field type). */
export const ENTRY_OPS = ["eq", "neq", "gt", "gte", "lt", "lte", "contains", "in", "between", "is_empty", "is_not_empty"] as const;
export type EntryOp = (typeof ENTRY_OPS)[number];
/** One condition, its value already checked against the field (a select's label resolved to its value). */
export type EntryCondition = { field: string; op: EntryOp; value?: unknown };
/** Conditions joined by and ("all") or or ("any"), a period, and free text over the table's text fields. */
export type EntryWhere = { match: "all" | "any"; conditions: EntryCondition[]; range: DayRange | null; search?: string };

/** One condition as SQL: the custom view's filterSql, plus `in` (any of the values) and `between` (both ends included). */
function conditionSql(col: Col, c: EntryCondition): SQL {
  if (c.op === "is_not_empty") return filterSql(col, { field: c.field, op: "not_empty" });
  if (c.op === "in") {
    const values = Array.isArray(c.value) ? c.value : [c.value];
    if (values.length === 0) return sql`false`;
    return sql`(${sql.join(
      values.map((v) => filterSql(col, { field: c.field, op: "eq", value: v as CustomFilter["value"] })),
      sql` or `,
    )})`;
  }
  if (c.op === "between") {
    const [lo, hi] = c.value as [CustomFilter["value"], CustomFilter["value"]];
    return sql`(${filterSql(col, { field: c.field, op: "gte", value: lo })} and ${filterSql(col, { field: c.field, op: "lte", value: hi })})`;
  }
  return filterSql(col, { field: c.field, op: c.op, value: c.value as CustomFilter["value"] });
}

/** An EntryWhere as `and ...`: the period on the collection's date, the conditions, and the text search. */
function entryWhereSql(col: Col, w: EntryWhere): SQL {
  const parts: SQL[] = [rangeSql(w.range)];
  if (w.conditions.length) parts.push(sql`and (${sql.join(w.conditions.map((c) => conditionSql(col, c)), w.match === "any" ? sql` or ` : sql` and `)})`);
  const term = w.search?.trim();
  if (term) {
    const like = `%${term.replace(/[%_\\]/g, (ch) => `\\${ch}`)}%`;
    const lower = term.toLowerCase();
    const matches = col.fields.flatMap((f) => {
      // A note matches its plain words (round 97, notes/rich.ts notePlain): its marks don't stand between them.
      if (isNoteField(f)) return [sql`regexp_replace(${fieldText(col, f.key)}, ${NOTE_MARKS_RE}, '', 'g') ilike ${like}`];
      if (f.type === "text" || f.type === "location") return [sql`${fieldText(col, f.key)} ilike ${like}`];
      if (f.type !== "select") return [];
      // A select stores the choice's value; the person (and the model) know it by its label. Both match: the labels
      // that contain the words are mapped to their values here, bound like any value.
      const values = (f.options.choices ?? []).filter((c) => c.label.toLowerCase().includes(lower)).map((c) => c.value);
      return [sql`${text(f.key)} ilike ${like}`, ...(values.length ? [sql`${text(f.key)} in (${sql.join(values.map((v) => sql`${v}`), sql`, `)})`] : [])];
    });
    parts.push(matches.length ? sql`and (${sql.join(matches, sql` or `)})` : sql`and false`);
  }
  return sql.join(parts, sql` `);
}

/** `occurredAt`: the instant; show it with localIso(APP_TZ, …) from the shared clock. */
export type EntryRow = { id: string; seq: number; data: Record<string, unknown>; occurredAt: Date };

/**
 * One page of a collection's entries matching `w`, in pageRows' order and paging, plus how many match in all (bounded
 * like a filtered count; skipped with `count: false`, then null). At most MAX_PAGE_SIZE rows, whatever `limit` says.
 */
export async function entryPage(
  tenantId: string,
  col: Col,
  w: EntryWhere,
  opts: { sort?: PageSort; limit: number; cursor?: string | null; count?: boolean },
): Promise<{ rows: EntryRow[]; nextCursor: string | null; total: number | null }> {
  const where = entryWhereSql(col, w);
  const [page, total] = await Promise.all([
    pageRows(tenantId, col, opts.sort, Math.max(1, Math.min(opts.limit, MAX_PAGE_SIZE)), opts.cursor, where),
    opts.count === false ? null : boundedCount(tenantId, col.id, where),
  ]);
  return { rows: page.rows.map((r) => ({ id: r.id, seq: r.seq, data: r.data as Record<string, unknown>, occurredAt: new Date(r.occurred_at) })), nextCursor: page.nextCursor, total };
}

export type EntryMetric = { fn: "count" | "sum" | "avg" | "min" | "max"; field?: string };
export type EntryGroup = { field: string } | { time: "day" | "week" | "month" } | undefined;
/** Values per metric, in the order asked, keyed `count` or `<fn>_<field>`. */
export type MetricValues = Record<string, number | null>;
export type AggregateBucket = { key: string; label: string; count: number; values: MetricValues };

/** Most buckets an aggregate returns. */
export const MAX_AGGREGATE_BUCKETS = 50;

/** A metric's key in the result: `count` (entries, whatever field is named), else `<fn>_<field>` ("sum_amount"). */
export const metricKey = (m: EntryMetric) => (m.fn === "count" ? "count" : `${m.fn}_${m.field ?? ""}`);

/** The stand-in date "field" of a collection without one: its rows date by occurred_at (when they were made). */
const OCCURRED = "(occurred)";

/**
 * Aggregates over a collection's entries matching `w`, computed by Postgres: every metric for each bucket of
 * `group` (a field's values, or the local day / week (its Monday) / month of the collection's date), and once over
 * everything as `total`. Value buckets come largest first by the first metric, date buckets oldest first (the newest
 * MAX_AGGREGATE_BUCKETS); `truncated` says there were more. A select's buckets carry their choice label.
 */
export async function entryAggregate(
  tenantId: string,
  col: Col,
  w: EntryWhere,
  metrics: EntryMetric[],
  group: EntryGroup,
): Promise<{ buckets: AggregateBucket[]; total: { count: number; values: MetricValues }; truncated: boolean }> {
  const where = entryWhereSql(col, w);
  const vs = metrics.map((m, i) => sql`${m.field ? num(m.field) : sql`null::numeric`} as v${sql.raw(String(i))}`);
  const aggs = metrics.map((m, i) => {
    const v = sql.raw(`v${i}`);
    const expr = { count: sql`count(*)`, sum: sql`coalesce(sum(${v}), 0)`, avg: sql`avg(${v})`, min: sql`min(${v})`, max: sql`max(${v})` }[m.fn];
    return sql`${expr} as m${sql.raw(String(i))}`;
  });
  const cols = sql.join([sql`count(*)::int as n`, ...aggs], sql`, `);
  const inner = (bucket: SQL) => sql`select ${sql.join([sql`${bucket} as x`, ...vs], sql`, `)} from records where ${inCollection(tenantId, col.id)} ${where}`;
  type Row = { x: string; n: number } & Record<string, string | number | null>;
  const valuesOf = (r: Row): MetricValues => Object.fromEntries(metrics.map((m, i) => [metricKey(m), r[`m${i}`] == null ? null : round2(r[`m${i}`])]));

  const { totalRow, groupRows } = await withTenant(tenantId, async (tx) => {
    const totalRow = (await tx.execute<Row>(sql`select ${cols} from (${inner(sql`null`)}) s`)).rows[0];
    if (!group) return { totalRow, groupRows: [] as Row[] };
    const byTime = "time" in group;
    const dated = byTime && !col.dateFieldKey ? { ...col, dateFieldKey: OCCURRED } : col;
    const x = byTime ? bucketSql(dated, { field: dated.dateFieldKey!, bucket: group.time }) : bucketSql(col, { field: group.field, bucket: "value" });
    const order = byTime ? sql`x desc` : metrics.length ? sql`m0 desc nulls last, x asc` : sql`n desc, x asc`;
    const rows = (await tx.execute<Row>(sql`select x, ${cols} from (${inner(x)}) s group by x order by ${order} limit ${MAX_AGGREGATE_BUCKETS + 1}`)).rows;
    return { totalRow, groupRows: rows };
  });
  const truncated = groupRows.length > MAX_AGGREGATE_BUCKETS;
  const kept = groupRows.slice(0, MAX_AGGREGATE_BUCKETS);
  if (group && "time" in group) kept.reverse();
  const labels = group && "field" in group ? choiceLabels(col, group.field) : new Map<string, string>();
  return {
    buckets: kept.map((r) => ({ key: r.x, label: labels.get(r.x) ?? bucketLabel(r.x), count: r.n, values: valuesOf(r) })),
    total: { count: totalRow?.n ?? 0, values: totalRow ? valuesOf(totalRow) : {} },
    truncated,
  };
}

/** The oldest and newest occurred_at of each of the tenant's collections that has entries (two index reads per table). */
export async function collectionSpans(tenantId: string, collectionIds: string[]): Promise<Map<string, { oldest: Date; newest: Date }>> {
  if (collectionIds.length === 0) return new Map();
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<{ id: string; oldest: Date | null; newest: Date | null }>(sql`
      select c.id,
        (select min(occurred_at) from records r where r.tenant_id = ${tenantId}::uuid and r.collection_id = c.id) as oldest,
        (select max(occurred_at) from records r where r.tenant_id = ${tenantId}::uuid and r.collection_id = c.id) as newest
      from collections c where c.tenant_id = ${tenantId}::uuid and c.id in (${sql.join(collectionIds.map((id) => sql`${id}::uuid`), sql`, `)})`),
  );
  return new Map(rows.filter((r) => r.oldest && r.newest).map((r) => [r.id, { oldest: new Date(r.oldest!), newest: new Date(r.newest!) }]));
}

type RecordAt = EntryRow & { collectionId: string; source: string; createdAt: Date; updatedAt: Date };

/** One entry of the tenant by id, with its collection, or null when it is not theirs (or not an entry at all). */
export async function recordById(tenantId: string, id: string): Promise<RecordAt | null> {
  if (!isUuid(id)) return null;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<{ id: string; seq: number; data: Record<string, unknown>; occurred_at: Date; collection_id: string; source: string; created_at: Date; updated_at: Date }>(sql`
      select id, seq, data, occurred_at, collection_id, source, created_at, updated_at from records where tenant_id = ${tenantId}::uuid and id = ${id}::uuid`),
  );
  const r = rows[0];
  return r
    ? { id: r.id, seq: r.seq, data: r.data, occurredAt: new Date(r.occurred_at), collectionId: r.collection_id, source: r.source, createdAt: new Date(r.created_at), updatedAt: new Date(r.updated_at) }
    : null;
}

/**
 * GET /api/records/[id]: one entry as a table's rows read gives it, with its table, or null when it isn't the tenant's.
 * The phone's drawer opens an entry by it when no page it has read holds it, in one read however long the table.
 */
export async function recordRow(tenantId: string, id: string): Promise<ResponseOf<"recordGet"> | null> {
  const r = await recordById(tenantId, id);
  return r
    ? { collectionId: r.collectionId, row: { id: r.id, seq: r.seq, data: r.data, source: r.source, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() } }
    : null;
}
