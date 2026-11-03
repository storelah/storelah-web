/**
 * Claude's writes on a money app (docs/architecture/template-foundation.md section 5, MCP). The locked tables'
 * add_entry, update_entry and delete_entry run as commands, so the engine holds Claude to the same rules as a person:
 * a commitment or Plan row from a pay-month start, no backdated Plan, the first Plan row kept. A row the app added is
 * refused with the way forward, except a date-only change to a payday's row, which moves that pay month's start.
 *
 * Values come keyed by field, as describe_app lists them, and amounts in ringgit, as the tables keep them. Each mapping
 * returns the command, or what to say instead.
 */
import { MAX_PM, naturalStarts } from "@storelah/shared/money/calendar";
import { APP_ROW_MCP_REASON } from "@storelah/shared/records/write-policy";
import type { CommandFacts, LockedTable, MoneyCommand } from "@storelah/shared/money/commands";
import { withTenant } from "@/lib/db/client";
import { and, eq } from "drizzle-orm";
import * as t from "@/lib/db/schema";
import { numbersCommand } from "@/lib/route-checks";
import type { MonthDay } from "@storelah/shared/money/ymd";
import { ENGINE_TABLES, findMoneyApp, MONEY_COLUMNS, type EngineTable } from "./store";

export { APP_ROW_MCP_REASON };

type Values = Readonly<Record<string, unknown>>;
type Mapped = { command: MoneyCommand } | { error: string };

/** The money app a table belongs to and which of its tables it is, or null when its app runs no engine. */
export async function moneyTableOf(tenantId: string, collectionId: string): Promise<{ slug: string; table: EngineTable } | null> {
  return withTenant(tenantId, async (tx) => {
    const [col] = await tx
      .select({ appId: t.collections.appId, slug: t.apps.slug })
      .from(t.collections)
      .innerJoin(t.apps, eq(t.apps.id, t.collections.appId))
      .where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId)))
      .limit(1);
    if (!col?.appId) return null;
    const app = await findMoneyApp(tx, tenantId, col.appId, "id");
    const table = app ? ENGINE_TABLES.find((name) => app.tables[name] === collectionId) : undefined;
    return table ? { slug: col.slug, table } : null;
  });
}

export const isLocked = (table: EngineTable): table is LockedTable => table === "commitments" || table === "plan";

const sen = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.round(n * 100) : null;
};
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
/**
 * A day Claude gives: a whole day of the month 1 to 31, or "last". Anything else is refused, not read leniently as a
 * stored row is (monthDayOf), where "5th" would fall on the month's last day.
 */
const day = (v: unknown): MonthDay | null => {
  const text = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
  if (text === "last") return "last";
  if (!/^\d{1,2}$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= 31 ? n : null;
};
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/** The command, once it has the shape the engine takes (whole sen, YYYY-MM-DD dates, ids). */
function checked(command: MoneyCommand): Mapped {
  return numbersCommand({ command }) ? { command } : { error: "Those values aren't a change the app can make. Check the amounts and the dates (YYYY-MM-DD)." };
}

const needs = () => {
  const c = MONEY_COLUMNS.commitments;
  return `A commitment needs ${c.what}, ${c.amount}, ${c.day} (a day of the month or "last") and ${c.from} (a pay-month start).`;
};

/** add_entry on Commitments or Plan: a new row from its `from`, which must be a pay-month start. */
export function addCommand(table: LockedTable, values: Values): Mapped {
  if (table === "plan") {
    const c = MONEY_COLUMNS.plan;
    const from = str(values[c.from]);
    const keep = num(values[c.keep]);
    if (!from || keep === null) return { error: `A Plan row needs ${c.from} (a pay-month start) and ${c.keep} (a whole percent).` };
    return checked({ kind: "changeKeep", from, keep });
  }
  const c = MONEY_COLUMNS.commitments;
  const what = str(values[c.what]);
  const amount = sen(values[c.amount]);
  const from = str(values[c.from]);
  const on = day(values[c.day]);
  if (!what || amount === null || on === null || !from) return { error: needs() };
  const until = str(values[c.until]);
  return checked({ kind: "changeCommitments", from, rows: [{ what, amount, day: on }], removed: [], ends: until ? [{ what, until }] : [] });
}

/** update_entry on Commitments or Plan: the row corrected where it stands, with the values not given kept. */
export function fixCommand(facts: CommandFacts, table: LockedTable, id: string, values: Values): Mapped {
  const has = (key: string) => Object.prototype.hasOwnProperty.call(values, key);
  if (table === "plan") {
    const c = MONEY_COLUMNS.plan;
    const row = facts.plan.find((r) => r.id === id);
    if (!row) return { error: `No Plan row with id "${id}".` };
    const keep = has(c.keep) ? num(values[c.keep]) : row.keep;
    const from = has(c.from) ? str(values[c.from]) : null;
    if (keep === null || (has(c.from) && !from)) return { error: `A Plan row keeps a whole percent from a date.` };
    return checked({ kind: "fixPlan", id, keep, ...(from && from !== row.from ? { from } : {}) });
  }
  const c = MONEY_COLUMNS.commitments;
  const row = facts.commitments.find((r) => r.id === id);
  if (!row) return { error: `No commitment with id "${id}".` };
  const what = has(c.what) ? str(values[c.what]) : row.what;
  const from = has(c.from) ? str(values[c.from]) : row.from;
  if (!what || !from) return { error: `A commitment keeps its ${c.what} and its ${c.from}.` };
  const on = has(c.day) ? day(values[c.day]) : row.day;
  if (on === null) return { error: needs() };
  return checked({
    kind: "fixCommitment",
    id,
    what,
    amount: has(c.amount) ? sen(values[c.amount]) : row.amount,
    day: on,
    from,
    until: has(c.until) ? str(values[c.until]) : row.until,
  });
}

/**
 * update_entry on a row the app added: only a new date for a payday's row, which moves that pay month's start
 * (moveStart, held to its neighbours). Anything else is refused with the way forward.
 */
export function moveCommand(facts: CommandFacts, recordId: string, values: Values, dateKey: string | null): Mapped {
  const keys = Object.keys(values);
  const date = dateKey && keys.length === 1 && keys[0] === dateKey ? str(values[dateKey]) : null;
  const posting = facts.postings.find((p) => p.recordId === recordId && p.kind === "repeat");
  const source = posting && facts.sources.find((s) => s.id === posting.sourceId);
  if (!date || !posting || !source?.startsPayMonth) return { error: APP_ROW_MCP_REASON };
  for (const { natural, pm } of naturalStarts(facts.state)) {
    if (natural === posting.natural) return checked({ kind: "moveStart", pm, date });
    if (natural > posting.natural || pm > MAX_PM) break;
  }
  return { error: APP_ROW_MCP_REASON };
}
