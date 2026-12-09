/**
 * Read-only tools for the agent's LLM: list entries and aggregate them.
 *
 * The LLM never sees or writes SQL. It names a table (by the label, key or option key it saw in its instructions), a
 * field key, a period word and an aggregate; each is checked against the session's schema snapshot and turned into a
 * parameterised drizzle `sql` fragment (field keys and values are bound, never spliced, as in src/lib/records.ts).
 * Aggregation runs in Postgres, so a year of entries costs one row back, and every query is scoped to one collection
 * inside `withTenant`, so RLS applies. Results are short plain text: they are read aloud.
 *
 * Saving and changing data is NOT a tool: that happens on the deterministic path before the LLM is involved.
 */
import { llm } from "@livekit/agents";
import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { withTenant } from "@/lib/db/client";
import type { Field } from "@/lib/db/schema";
import { bucketValueSql, yesSql } from "@/lib/records";
import { placeWords } from "@storelah/shared/location";
import { notePlain } from "@storelah/shared/notes/rich";
import { isNoteLike } from "@storelah/shared/registry/fields";
import { isYes } from "@storelah/shared/records/filters";
import type { SchemaSnapshot, TableCtx } from "../contracts";
import { addDays, localDate } from "../session/clock";
import { failureLog } from "@/lib/ingest/capture-log";

export const PERIODS = ["today", "yesterday", "this_week", "last_week", "this_month", "last_month", "this_year", "last_n_days", "all"] as const;
export type Period = (typeof PERIODS)[number];
export const METRICS = ["count", "sum", "avg", "min", "max"] as const;
export type Metric = (typeof METRICS)[number];
const DATE_BUCKETS = ["day", "week", "month"] as const;

const MAX_ROWS = 10;
const MAX_GROUPS = 12;

export type ToolDeps = { tenantId: string; schema: () => SchemaSnapshot; timeZone: string };

// ---- resolution against the schema -------------------------------------------------------------

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, " ");

export function resolveTable(schema: SchemaSnapshot, name: string): TableCtx | null {
  const n = norm(name);
  return (
    schema.tables.find((t) => t.key === name || t.collectionId === name) ??
    schema.tables.find((t) => norm(t.label) === n || norm(t.collectionKey) === n) ??
    schema.tables.find((t) => norm(`${t.app.name} ${t.label}`) === n || norm(`${t.app.name} / ${t.label}`) === n) ??
    schema.tables.find((t) => norm(t.label).includes(n) || n.includes(norm(t.label))) ??
    null
  );
}

function resolveField(table: TableCtx, name: string): Field | null {
  const n = norm(name);
  return table.fields.find((f) => f.key === name) ?? table.fields.find((f) => norm(f.label) === n || norm(f.key) === n) ?? null;
}

const isNumeric = (f: Field) => f.type === "number" || f.type === "currency";

// ---- periods -----------------------------------------------------------------------------------

/** [from, to) as local dates; null bounds mean open. */
export function periodRange(period: Period, today: string, nDays = 7): { from: string | null; to: string | null } {
  const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const monthStart = `${today.slice(0, 7)}-01`;
  switch (period) {
    case "today":
      return { from: today, to: addDays(today, 1) };
    case "yesterday":
      return { from: addDays(today, -1), to: today };
    case "this_week":
      return { from: addDays(today, -dow), to: addDays(today, 1) };
    case "last_week":
      return { from: addDays(today, -dow - 7), to: addDays(today, -dow) };
    case "this_month":
      return { from: monthStart, to: addDays(today, 1) };
    case "last_month": {
      const d = new Date(`${monthStart}T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() - 1);
      return { from: d.toISOString().slice(0, 10), to: monthStart };
    }
    case "this_year":
      return { from: `${today.slice(0, 4)}-01-01`, to: addDays(today, 1) };
    case "last_n_days":
      return { from: addDays(today, -(Math.max(1, Math.min(366, Math.round(nDays))) - 1)), to: addDays(today, 1) };
    default:
      return { from: null, to: null };
  }
}

// ---- SQL fragments (field keys and values always bound) ----------------------------------------

const text = (key: string) => sql`data->>${key}::text`;
const json = (key: string) => sql`data->${key}::text`;
/** The group every place with no name falls in (get_summary), and the labels that make a place nameless (placeWords). */
const UNNAMED = "\u2063unnamed place";
// placeWords' patterns (packages/shared/src/location.ts COORDS_ONLY, PLUS_CODE), matched on the label with its whitespace
// collapsed, as there.
const NAMELESS_PLACE_SQL =
  String.raw`^\(?\s*[+-]?\d{1,3}(\.\d+)?(\s*°)?(\s*[NSEW])?\s*[,;]?\s*[+-]?\d{1,3}(\.\d+)?(\s*°)?(\s*[NSEW])?\s*\)?$` +
  String.raw`|^[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{0,3}$`;
/** A place's words: its label, or the value itself for one stored as plain text (src/lib/records.ts placeText). */
const placeText = (key: string) => sql`coalesce(${json(key)}->>'label', case when jsonb_typeof(${json(key)}) = 'string' then ${text(key)} end)`;
const num = (key: string) => sql`case when jsonb_typeof(${json(key)}) = 'number' then (${text(key)})::numeric end`;

function rangeSql(range: { from: string | null; to: string | null }, tz: string): SQL {
  const parts: SQL[] = [];
  if (range.from) parts.push(sql`and occurred_at >= (${range.from}::date::timestamp at time zone ${tz})`);
  if (range.to) parts.push(sql`and occurred_at < (${range.to}::date::timestamp at time zone ${tz})`);
  return sql.join(parts, sql` `);
}

const FilterSchema = z.object({
  field: z.string().describe("Field key or label"),
  equals: z.union([z.string(), z.number(), z.boolean()]).describe("Value the field must equal (for a choice field: its value or label)"),
});
type Filter = z.infer<typeof FilterSchema>;

function filterSql(table: TableCtx, f: Filter): { sql: SQL } | { error: string } {
  const field = resolveField(table, f.field);
  if (!field) return { error: `No field "${f.field}" in ${table.label}. Fields: ${table.fields.map((x) => x.key).join(", ")}.` };
  if (isNumeric(field)) {
    const n = Number(f.equals);
    if (!Number.isFinite(n)) return { error: `${field.label} is a number.` };
    return { sql: sql`and ${num(field.key)} = ${n}::numeric` };
  }
  if (field.type === "boolean") {
    // As every other reader of a yes or no (yesSql): one never set is no, so "not done" finds a to-do never ticked.
    const b = f.equals === true || String(f.equals).toLowerCase() === "true" || String(f.equals).toLowerCase() === "yes";
    return { sql: sql`and ${yesSql(field.key)} = ${b}` };
  }
  if (field.type === "select") {
    const choice = (field.options.choices ?? []).find((c) => c.value === f.equals || norm(c.label) === norm(String(f.equals)) || norm(c.value) === norm(String(f.equals)));
    if (!choice) return { error: `${field.label} has no choice "${f.equals}". Choices: ${(field.options.choices ?? []).map((c) => c.label).join(", ")}.` };
    return { sql: sql`and ${text(field.key)} = ${choice.value}` };
  }
  if (field.type === "date" || field.type === "datetime") {
    return { sql: sql`and left(${text(field.key)}, 10) = ${String(f.equals).slice(0, 10)}` };
  }
  if (field.type === "location") {
    // A place matches on its words: "KLCC" finds "KLCC Park, Kuala Lumpur".
    return { sql: sql`and ${placeText(field.key)} ilike ${`%${String(f.equals).replace(/[\\%_]/g, "\\$&")}%`}` };
  }
  return { sql: sql`and lower(${text(field.key)}) = lower(${String(f.equals)})` };
}

// ---- formatting --------------------------------------------------------------------------------

const round2 = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;

export function speakValue(field: Field, v: unknown): string {
  if (v == null || v === "") return "";
  if (field.type === "select") return (field.options.choices ?? []).find((c) => c.value === v)?.label ?? String(v);
  if (field.type === "currency") return `${field.options.currency ?? ""} ${round2(v)}`.trim();
  if (field.type === "number") return `${round2(v)}${field.options.unit ? ` ${field.options.unit}` : ""}`;
  if (field.type === "boolean") return isYes(v) ? "yes" : "no";
  // Its words only: a place with no name is never read out as coordinates.
  if (field.type === "location") return placeWords(v).slice(0, 80);
  // A note's plain words on the row's one line (round 97): its marks and list lines are the app's layout, never read out.
  if (field.type === "text" && isNoteLike(field)) return notePlain(String(v)).slice(0, 80);
  return String(v).slice(0, 80);
}

// ---- the tools ---------------------------------------------------------------------------------

export async function getRecords(
  deps: ToolDeps,
  args: { table: string; filters?: Filter[]; period?: Period; n_days?: number; limit?: number },
): Promise<string> {
  const table = resolveTable(deps.schema(), args.table);
  if (!table) return `No table called "${args.table}". Tables: ${deps.schema().tables.map((t) => t.label).join(", ")}.`;
  const where: SQL[] = [rangeSql(periodRange(args.period ?? "all", localDate(deps.timeZone), args.n_days), deps.timeZone)];
  for (const f of args.filters ?? []) {
    const r = filterSql(table, f);
    if ("error" in r) return r.error;
    where.push(r.sql);
  }
  const limit = Math.max(1, Math.min(MAX_ROWS, Math.round(args.limit ?? 5)));
  const { rows } = await withTenant(deps.tenantId, (tx) =>
    tx.execute<{ data: Record<string, unknown>; total: number }>(sql`
      select data, count(*) over ()::int as total from records
      where tenant_id = ${deps.tenantId}::uuid and collection_id = ${table.collectionId}::uuid ${sql.join(where, sql` `)}
      order by occurred_at desc, seq desc limit ${limit}`),
  );
  if (rows.length === 0) return `No entries in ${table.label} for that.`;
  const lines = rows.map((r, i) => `${i + 1}. ${table.fields.map((f) => [f.label, speakValue(f, r.data[f.key])] as const).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("; ")}`);
  const total = rows[0].total;
  return `${table.label}, ${total} matching entr${total === 1 ? "y" : "ies"}${total > rows.length ? `, newest ${rows.length} shown` : ""}:\n${lines.join("\n")}`;
}

export async function getSummary(
  deps: ToolDeps,
  args: { table: string; period: Period; n_days?: number; metric: Metric; field?: string; group_by?: string; filters?: Filter[] },
): Promise<string> {
  const table = resolveTable(deps.schema(), args.table);
  if (!table) return `No table called "${args.table}". Tables: ${deps.schema().tables.map((t) => t.label).join(", ")}.`;
  let field: Field | null = null;
  if (args.metric !== "count") {
    field = args.field ? resolveField(table, args.field) : (table.fields.find((f) => f.type === "currency") ?? table.fields.find(isNumeric) ?? null);
    if (!field || !isNumeric(field)) return `${args.metric} needs a number field. Number fields in ${table.label}: ${table.fields.filter(isNumeric).map((f) => f.key).join(", ") || "none"}.`;
  }
  const where: SQL[] = [rangeSql(periodRange(args.period, localDate(deps.timeZone), args.n_days), deps.timeZone)];
  for (const f of args.filters ?? []) {
    const r = filterSql(table, f);
    if ("error" in r) return r.error;
    where.push(r.sql);
  }
  const v = field ? num(field.key) : sql`null::numeric`;
  const agg = { count: sql`count(*)`, sum: sql`coalesce(sum(v), 0)`, avg: sql`coalesce(avg(v), 0)`, min: sql`min(v)`, max: sql`max(v)` }[args.metric];
  const periodWords = args.period === "last_n_days" ? `the last ${args.n_days ?? 7} days` : args.period.replace(/_/g, " ");
  const unit = field?.type === "currency" ? (field.options.currency ?? "") : (field?.options.unit ?? "");
  const say = (n: unknown) => (args.metric === "count" ? String(Number(n ?? 0)) : `${round2(n)}${unit ? ` ${unit}` : ""}`);

  if (!args.group_by) {
    const { rows } = await withTenant(deps.tenantId, (tx) =>
      tx.execute<{ value: string | null; n: number }>(sql`
        select ${agg} as value, count(*)::int as n
        from (select ${v} as v from records where tenant_id = ${deps.tenantId}::uuid and collection_id = ${table.collectionId}::uuid ${sql.join(where, sql` `)}) s`),
    );
    const r = rows[0];
    return `${table.label}, ${periodWords}: ${args.metric}${field ? ` of ${field.label}` : ""} = ${say(r?.value)} (${r?.n ?? 0} entries).`;
  }

  const bucket = (DATE_BUCKETS as readonly string[]).includes(args.group_by) ? (args.group_by as (typeof DATE_BUCKETS)[number]) : null;
  const groupField = bucket ? null : resolveField(table, args.group_by);
  if (!bucket && !groupField) return `Cannot group by "${args.group_by}". Use day, week, month or one of: ${table.fields.filter((f) => f.type === "select" || f.type === "text" || f.type === "boolean" || f.type === "location").map((f) => f.key).join(", ")}.`;
  let x: SQL;
  if (bucket || (groupField && (groupField.type === "date" || groupField.type === "datetime"))) {
    const local = sql`(occurred_at at time zone ${deps.timeZone})`;
    x = bucket === "month" ? sql`to_char(${local}, 'YYYY-MM')` : bucket === "week" ? sql`to_char(date_trunc('week', ${local}), 'YYYY-MM-DD')` : sql`to_char(${local}, 'YYYY-MM-DD')`;
  } else {
    x =
      groupField!.type === "location"
        ? // Every place with no name (its label only coordinates or a Plus Code) is one group, never one per GPS reading.
          sql`coalesce(case when btrim(regexp_replace(${placeText(groupField!.key)}, '\\s+', ' ', 'g')) ~* ${NAMELESS_PLACE_SQL} then ${UNNAMED} else ${placeText(groupField!.key)} end, '(none)')`
        : // A yes or no is "true" or "false", one never set among the "false", as every grouping has it (bucketValueSql).
          sql`coalesce(${bucketValueSql(table, groupField!.key)}, '(none)')`;
  }
  // Per group, with no 0 for an average of nothing (that would pull a merged average down) and how many values each
  // average stands on (nv). More groups than are shown are read, so groups merged below (same words) are whole.
  const groupAgg = args.metric === "avg" ? sql`avg(v)` : agg;
  const { rows } = await withTenant(deps.tenantId, (tx) =>
    tx.execute<{ x: string; value: string | null; n: number; nv: number }>(sql`
      select x, ${groupAgg} as value, count(*)::int as n, count(v)::int as nv
      from (select ${x} as x, ${v} as v from records where tenant_id = ${deps.tenantId}::uuid and collection_id = ${table.collectionId}::uuid ${sql.join(where, sql` `)}) s
      group by x order by ${args.metric === "count" ? sql`count(*)` : groupAgg} desc nulls last limit ${MAX_GROUPS * 4}`),
  );
  if (rows.length === 0) return `No entries in ${table.label} for ${periodWords}.`;
  const label = (raw: string) =>
    groupField?.type === "select"
      ? ((groupField.options.choices ?? []).find((c) => c.value === raw)?.label ?? raw)
      : groupField?.type === "boolean"
        ? speakValue(groupField, raw === "true")
        : // A place by its words: one with no name is never read out as coordinates.
        groupField?.type === "location" && raw !== "(none)"
        ? raw === UNNAMED
          ? "a place with no name"
          : placeWords(raw) || "a place with no name"
        : raw;
  // Groups that read the same are one (every nameless place, whatever the SQL pattern caught): counts and sums add up,
  // an average is weighted by how many values it stands on, a min or max is the min or max.
  const merged = new Map<string, { value: number | null; n: number; nv: number }>();
  for (const r of rows) {
    const key = label(r.x);
    const v = r.value === null ? null : Number(r.value);
    const at = merged.get(key);
    if (!at) {
      merged.set(key, { value: v, n: r.n, nv: r.nv });
      continue;
    }
    const both = at.value !== null && v !== null;
    const value =
      args.metric === "avg"
        ? both ? (at.value! * at.nv + v! * r.nv) / (at.nv + r.nv) : (at.value ?? v)
        : args.metric === "min"
          ? both ? Math.min(at.value!, v!) : (at.value ?? v)
          : args.metric === "max"
            ? both ? Math.max(at.value!, v!) : (at.value ?? v)
            : (at.value ?? 0) + (v ?? 0);
    merged.set(key, { value, n: at.n + r.n, nv: at.nv + r.nv });
  }
  // Highest first again after merging, then the first MAX_GROUPS; an average of nothing reads 0 only now.
  const sorted = [...merged.entries()]
    .map(([k, m]) => [k, { ...m, value: m.value ?? (args.metric === "avg" ? 0 : null) }] as const)
    .sort(([, a], [, b]) => (args.metric === "count" ? b.n - a.n : (b.value ?? -Infinity) - (a.value ?? -Infinity)))
    .slice(0, MAX_GROUPS);
  const lines = sorted.map(([k, m]) => `${k}: ${say(m.value)} (${m.n})`);
  return `${table.label}, ${periodWords}, ${args.metric}${field ? ` of ${field.label}` : ""} by ${groupField?.label ?? bucket}:\n${lines.join("\n")}`;
}

/** Wraps a tool body so a DB error becomes a sentence the LLM can relay, never an exception in the voice pipeline. */
async function safe(name: string, fn: () => Promise<string>): Promise<string> {
  try {
    return await fn();
  } catch (e) {
    console.warn(`[agent] tool ${name} failed: ${failureLog(e)}`);
    return "The data could not be read just now.";
  }
}

export function buildTools(deps: ToolDeps) {
  return {
    get_records: llm.tool({
      description:
        "List the user's newest entries in one table, optionally filtered. Use for questions like 'what did I log today' or 'show my last workouts'. Read-only.",
      parameters: z.object({
        table: z.string().describe("Table name exactly as listed in your instructions"),
        filters: z.array(FilterSchema).optional().describe("Field equals value conditions, all must match"),
        period: z.enum(PERIODS).optional().describe("Time window by when the entry happened; default all"),
        n_days: z.number().optional().describe("Only with period last_n_days"),
        limit: z.number().optional().describe("How many entries, 1-10, default 5"),
      }),
      execute: async (args) => safe("get_records", () => getRecords(deps, args)),
    }),
    get_summary: llm.tool({
      description:
        "Count, total, average, min or max of the user's entries in one table over a period, optionally grouped by a choice field or by day/week/month. Use for any 'how much', 'how many', 'total', 'average' or 'which category' question. Read-only.",
      parameters: z.object({
        table: z.string().describe("Table name exactly as listed in your instructions"),
        period: z.enum(PERIODS).describe("Time window by when the entry happened"),
        n_days: z.number().optional().describe("Only with period last_n_days"),
        metric: z.enum(METRICS),
        field: z.string().optional().describe("Number field to aggregate; defaults to the table's amount"),
        group_by: z.string().optional().describe("A choice, text or place field key, or day, week, month"),
        filters: z.array(FilterSchema).optional(),
      }),
      execute: async (args) => safe("get_summary", () => getSummary(deps, args)),
    }),
  };
}
