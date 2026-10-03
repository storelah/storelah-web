/**
 * Record reads. Each component asks the database for exactly what it draws:
 * a summary card gets one number, a chart gets its buckets, a table gets one
 * page, a calendar gets one month. Nothing here loads a collection in bulk, so
 * the cost of opening an app does not grow with the number of entries.
 *
 * Every query is scoped to one collection (an index range on
 * records_collection_occurred or records_collection_seq) and runs inside
 * withTenant, so row-level security applies.
 *
 * Field keys are always bound as parameters (`data->>$1`), never spliced into
 * the SQL text.
 */
import { sql, type SQL } from "drizzle-orm";
import type { CollectionWithFields } from "@/lib/apps";
import { withTenant } from "@/lib/db/client";
import { APP_TZ, localToday } from "@/lib/format";
import type { CalendarConfig, ChartConfig, SummaryCardConfig, TableConfig } from "@/lib/registry/components";
import type { CustomFilter, CustomQuery } from "@/lib/registry/custom";

type Col = Pick<CollectionWithFields, "id" | "dateFieldKey" | "fields">;

/** A field's value as text / as JSON / as a number (null when it is not a number). */
const text = (key: string) => sql`data->>${key}::text`;
const json = (key: string) => sql`data->${key}::text`;
const num = (key: string) => sql`case when jsonb_typeof(${json(key)}) = 'number' then (${text(key)})::numeric end`;

/**
 * A date field's value as a timestamp. The collection's own date field is the
 * typed, indexed column `occurred_at`; any other date field is parsed from the
 * JSON value by record_ts(), which returns null instead of failing.
 */
const ts = (col: Col, key: string) => (key === col.dateFieldKey ? sql`occurred_at` : sql`record_ts(${text(key)})`);

const round2 = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;

// ---- summary card ------------------------------------------------------------

function periodStart(period: SummaryCardConfig["period"]): Date | null {
  if (period === "all") return null;
  const today = localToday();
  const start = new Date(`${today}T00:00:00+08:00`);
  if (period === "today") return start;
  if (period === "week") {
    const local = new Date(`${today}T00:00:00Z`);
    start.setUTCDate(start.getUTCDate() - ((local.getUTCDay() + 6) % 7)); // back to Monday
    return start;
  }
  return new Date(`${today.slice(0, 7)}-01T00:00:00+08:00`);
}

/** select count, sum, avg, min, max of one numeric field over the matching entries of a collection. */
function aggregateSql(col: Col, field: string | undefined, where: SQL) {
  const v = field ? num(field) : sql`null::numeric`;
  return sql`
    select count(*)::int as count, sum(v) as sum, avg(v) as avg, min(v) as min, max(v) as max
    from (select ${v} as v from records where collection_id = ${col.id}::uuid ${where}) s`;
}

type AggregateRow = { count: number; sum: string | null; avg: string | null; min: string | null; max: string | null };

const periodSql = (period: SummaryCardConfig["period"] | undefined) => {
  const from = period ? periodStart(period) : null;
  return from ? sql`and occurred_at >= ${from.toISOString()}::timestamptz` : sql``;
};

/** One aggregate over the period. Returns a single number. */
export async function summaryValue(tenantId: string, col: Col, cfg: SummaryCardConfig): Promise<number> {
  const { rows } = await withTenant(tenantId, (tx) => tx.execute<AggregateRow>(aggregateSql(col, cfg.field, periodSql(cfg.period))));
  return round2(rows[0]?.[cfg.aggregate]);
}

// ---- chart -------------------------------------------------------------------

/** Most recent date buckets kept, and most value buckets kept. Keeps the payload and the drawing bounded. */
const MAX_DATE_BUCKETS = 90;
const MAX_VALUE_BUCKETS = 50;

type SeriesSpec = { x: { field: string; bucket: ChartConfig["x"]["bucket"] }; y: { aggregate: ChartConfig["y"]["aggregate"]; field?: string } };

/** The GROUP BY behind a chart: one row per bucket, newest date buckets or first value buckets, at most `limit`. */
function seriesSql(col: Col, spec: SeriesSpec, where: SQL, limit?: number) {
  const byDate = spec.x.bucket !== "value";
  let x: SQL;
  if (!byDate) {
    x = sql`coalesce(${text(spec.x.field)}, '(none)')`;
  } else {
    const local = sql`(${ts(col, spec.x.field)} at time zone ${APP_TZ})`;
    const label =
      spec.x.bucket === "day"
        ? sql`to_char(${local}, 'YYYY-MM-DD')`
        : spec.x.bucket === "week"
          ? sql`to_char(date_trunc('week', ${local}), 'YYYY-MM-DD')` // Monday of that week
          : sql`to_char(${local}, 'YYYY-MM')`;
    x = sql`coalesce(${label}, '(no date)')`;
  }
  const y = spec.y.field ? num(spec.y.field) : sql`null::numeric`;
  const agg = {
    count: sql`count(*)`,
    sum: sql`coalesce(sum(v), 0)`,
    avg: sql`coalesce(avg(v), 0)`,
    min: sql`coalesce(min(v), 0)`,
    max: sql`coalesce(max(v), 0)`,
  }[spec.y.aggregate];
  return sql`
    select x, ${agg} as value
    from (select ${x} as x, ${y} as v from records where collection_id = ${col.id}::uuid ${where}) s
    group by x
    order by x ${byDate ? sql`desc` : sql`asc`}
    limit ${Math.min(limit ?? Infinity, byDate ? MAX_DATE_BUCKETS : MAX_VALUE_BUCKETS)}`;
}

/** Rows of seriesSql as points: oldest date bucket first, select values shown by their choice label. */
function seriesPoints(col: Col, spec: SeriesSpec, rows: { x: string; value: string }[]) {
  if (spec.x.bucket !== "value") rows.reverse(); // newest N buckets, shown oldest first
  const choiceLabel = new Map((col.fields.find((f) => f.key === spec.x.field)?.options.choices ?? []).map((c) => [c.value, c.label]));
  return rows.map((r) => ({ label: choiceLabel.get(r.x) ?? r.x, value: round2(r.value) }));
}

/** GROUP BY in the database. Returns one point per bucket. */
export async function chartSeries(tenantId: string, col: Col, cfg: ChartConfig): Promise<{ label: string; value: number }[]> {
  const { rows } = await withTenant(tenantId, (tx) => tx.execute<{ x: string; value: string }>(seriesSql(col, cfg, sql``)));
  return seriesPoints(col, cfg, rows);
}

// ---- table -------------------------------------------------------------------

export type TableRow = { id: string; seq: number; data: Record<string, unknown>; source: string };
export type TablePage = { rows: TableRow[]; nextCursor: string | null };

const PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

/** Opaque to the client. `s` = last seq, `o` = last occurred_at (full precision text), `n` = offset. */
type Cursor = { s?: number; o?: string; n?: number };

const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString("base64url");

function decodeCursor(raw: string | null | undefined): Cursor {
  if (!raw) return {};
  try {
    const c = JSON.parse(Buffer.from(raw, "base64url").toString()) as Cursor;
    return {
      s: Number.isInteger(c.s) ? c.s : undefined,
      o: typeof c.o === "string" ? c.o : undefined,
      n: Number.isInteger(c.n) && c.n! >= 0 ? c.n : undefined,
    };
  } catch {
    return {};
  }
}

/**
 * One page of a table.
 *  - no sort: newest first by entry number; keyset on (collection_id, seq).
 *  - sorted by the collection's date field: keyset on (collection_id, occurred_at, seq).
 *    Both read exactly one page from an index, however deep the page is.
 *  - sorted by any other field: ordered by the JSON value inside this collection's rows
 *    and paged by offset. Bounded by the collection, not by the whole records table.
 */
export async function tablePage(tenantId: string, col: Col, cfg: TableConfig, cursor?: string | null): Promise<TablePage> {
  const size = Math.min(cfg.limit ?? PAGE_SIZE, MAX_PAGE_SIZE);
  const c = decodeCursor(cursor);
  const desc = (cfg.sort?.direction ?? "desc") === "desc";
  const dir = desc ? sql`desc` : sql`asc`;
  let where = sql`collection_id = ${col.id}::uuid`;
  let order: SQL;
  let offset = sql``;
  const mode = !cfg.sort ? "seq" : cfg.sort.field === col.dateFieldKey ? "date" : "field";

  if (mode === "seq") {
    if (c.s != null) where = sql`${where} and seq < ${c.s}`;
    order = sql`seq desc`;
  } else if (mode === "date") {
    if (c.o != null && c.s != null) where = sql`${where} and (occurred_at, seq) ${desc ? sql`<` : sql`>`} (${c.o}::timestamptz, ${c.s})`;
    order = sql`occurred_at ${dir}, seq ${dir}`;
  } else {
    const field = col.fields.find((f) => f.key === cfg.sort!.field);
    const expr = field && (field.type === "number" || field.type === "currency") ? num(field.key) : text(cfg.sort!.field);
    order = sql`${expr} ${dir} nulls last, seq desc`;
    if (c.n) offset = sql`offset ${c.n}`;
  }

  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<TableRow & { oc: string }>(sql`
      select id, seq, data, source, occurred_at::text as oc
      from records where ${where} order by ${order} limit ${size + 1} ${offset}`),
  );
  const page = rows.slice(0, size);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length <= size || !last
      ? null
      : encodeCursor(mode === "seq" ? { s: last.seq } : mode === "date" ? { o: last.oc, s: last.seq } : { n: (c.n ?? 0) + size });
  return { rows: page.map(({ id, seq, data, source }) => ({ id, seq, data, source })), nextCursor };
}

export async function countRecords(tenantId: string, collectionId: string): Promise<number> {
  const { rows } = await withTenant(tenantId, (tx) => tx.execute<{ n: number }>(sql`select count(*)::int as n from records where collection_id = ${collectionId}::uuid`));
  return rows[0]?.n ?? 0;
}

// ---- calendar ----------------------------------------------------------------

/** `value` is what a heatmap shades by: the count, or the day's total of the heat field. */
export type CalendarDay = { day: string; count: number; value: number; titles: unknown[] };

/** One month, already grouped by day: at most 31 rows, each with a count, its heat value and its two newest titles. */
export async function calendarMonth(tenantId: string, col: Col, cfg: CalendarConfig, month: string): Promise<CalendarDay[]> {
  const [y, m] = month.split("-").map(Number);
  const start = new Date(`${month}-01T00:00:00+08:00`);
  const end = new Date(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01T00:00:00+08:00`);
  const when = () => ts(col, cfg.dateField);
  const heatSum = cfg.style === "heatmap" && cfg.heat?.aggregate === "sum" ? cfg.heat.field : undefined;
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<CalendarDay>(sql`
      select day, count(*)::int as count, ${heatSum ? sql`coalesce(sum(amount), 0)::float8` : sql`count(*)::int`} as value,
        jsonb_path_query_array(jsonb_agg(title order by seq desc), '$[0 to 1]') as titles
      from (
        select to_char(${when()} at time zone ${APP_TZ}, 'YYYY-MM-DD') as day, ${json(cfg.titleField)} as title, seq,
          ${heatSum ? num(heatSum) : sql`null`} as amount
        from records
        where collection_id = ${col.id}::uuid
          and ${when()} >= ${start.toISOString()}::timestamptz and ${when()} < ${end.toISOString()}::timestamptz
          and ${text(cfg.dateField)} is not null
      ) s
      group by day`),
  );
  return rows;
}

// ---- custom component -------------------------------------------------------

export type CustomResult = { kind: "value"; value: number } | { kind: "series"; points: { label: string; value: number }[] } | { kind: "rows"; rows: Record<string, unknown>[] };

/** One filter as a WHERE fragment. Numbers compare as numbers, dates as timestamps, everything else as text; values are bound. */
function filterSql(col: Col, f: CustomFilter): SQL {
  const field = col.fields.find((x) => x.key === f.field);
  if (f.op === "is_empty") return sql`coalesce(${text(f.field)}, '') = ''`;
  if (f.op === "not_empty") return sql`coalesce(${text(f.field)}, '') <> ''`;
  const v = f.value ?? "";
  if (f.op === "contains") return sql`${text(f.field)} ilike ${`%${String(v).replace(/[%_\\]/g, (c) => `\\${c}`)}%`}`;
  const cmp = { eq: sql`=`, neq: sql`<>`, gt: sql`>`, gte: sql`>=`, lt: sql`<`, lte: sql`<=` }[f.op];
  const numeric = field && (field.type === "number" || field.type === "currency");
  const dated = field && (field.type === "date" || field.type === "datetime");
  if (numeric) return sql`${num(f.field)} ${cmp} ${Number(v)}::numeric`;
  if (dated) return sql`${ts(col, f.field)} ${cmp} record_ts(${String(v)})`;
  if (typeof v === "boolean") return sql`(${json(f.field)} = ${String(v)}::jsonb) = ${f.op !== "neq"}`;
  return f.op === "neq" ? sql`${text(f.field)} is distinct from ${String(v)}` : sql`${text(f.field)} ${cmp} ${String(v)}`;
}

/** Most rows a custom view lists. */
const MAX_CUSTOM_ROWS = 24;

/**
 * The named queries of a custom component (src/lib/registry/custom.ts), run in one tenant
 * transaction. Each is bounded like the built-in components: one aggregate row, at most 24
 * groups, at most 24 entries.
 */
export async function customData(tenantId: string, col: Col, queries: CustomQuery[]): Promise<Record<string, CustomResult>> {
  return withTenant(tenantId, async (tx) => {
    const out: Record<string, CustomResult> = {};
    for (const q of queries) {
      const where = sql.join([periodSql(q.period), ...(q.filters ?? []).map((f) => sql`and ${filterSql(col, f)}`)], sql` `);
      if (q.kind === "value") {
        const { rows } = await tx.execute<AggregateRow>(aggregateSql(col, q.field, where));
        out[q.name] = { kind: "value", value: round2(rows[0]?.[q.aggregate ?? "count"]) };
      } else if (q.kind === "series") {
        const spec: SeriesSpec = { x: q.groupBy!, y: { aggregate: q.aggregate ?? "count", field: q.field } };
        const { rows } = await tx.execute<{ x: string; value: string }>(seriesSql(col, spec, where, q.limit ?? MAX_CUSTOM_ROWS));
        out[q.name] = { kind: "series", points: seriesPoints(col, spec, rows) };
      } else {
        const sortField = q.sort && col.fields.find((f) => f.key === q.sort!.field);
        const dir = q.sort?.direction === "asc" ? sql`asc` : sql`desc`;
        const order = !q.sort
          ? sql`seq desc`
          : q.sort.field === col.dateFieldKey
            ? sql`occurred_at ${dir}, seq desc`
            : sql`${sortField && (sortField.type === "number" || sortField.type === "currency") ? num(q.sort.field) : text(q.sort.field)} ${dir} nulls last, seq desc`;
        const { rows } = await tx.execute<{ data: Record<string, unknown> }>(sql`
          select data from records where collection_id = ${col.id}::uuid ${where}
          order by ${order} limit ${Math.min(q.limit ?? 12, MAX_CUSTOM_ROWS)}`);
        out[q.name] = { kind: "rows", rows: rows.map((r) => r.data) };
      }
    }
    return out;
  });
}

// ---- apps grid preview -------------------------------------------------------

export type PreviewRow = { id: string; collectionId: string; data: Record<string, unknown> };

/** The newest `perCollection` rows of each given collection, in one query (a lateral index scan per collection). */
export async function previewRows(tenantId: string, collectionIds: string[], perCollection = 6): Promise<PreviewRow[]> {
  if (collectionIds.length === 0) return [];
  const ids = sql.join(
    collectionIds.map((id) => sql`(${id}::uuid)`),
    sql`, `,
  );
  const { rows } = await withTenant(tenantId, (tx) =>
    tx.execute<PreviewRow>(sql`
      select r.id, r.collection_id as "collectionId", r.data
      from (values ${ids}) c(id)
      cross join lateral (select id, collection_id, data, seq from records where collection_id = c.id order by seq desc limit ${perCollection}) r
      order by r.collection_id, r.seq desc`),
  );
  return rows;
}
