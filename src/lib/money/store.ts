/**
 * Where a money app's facts live, and the one place that writes them. The engine (packages/shared/src/money) is pure:
 * it takes facts and returns effects. This reads the facts from the app's tables and applies the effects.
 *
 * - Reading for a screen (`loadMoney`) is one REPEATABLE READ transaction, so Money in, the sources, the postings and
 *   the spending all come from one snapshot, and a row the scheduled job commits halfway through can't count twice.
 * - A command (`runCommand`) waits for the app's lock, then reads and writes in one transaction as actor `app`, so only
 *   the app writes the locked tables and two commands on one app run one after the other: the second reads what the
 *   first wrote. It runs at READ COMMITTED, because a REPEATABLE READ snapshot is taken before the lock is granted and
 *   would miss the first command's rows.
 *
 * Amounts are whole sen in the engine and ringgit in the rows. A row's day is its `occurred_at` in APP_TZ.
 */
import { randomUUID } from "node:crypto";
import { APP_TZ, localIso } from "@storelah/shared/clock";
import type { EngineState } from "@storelah/shared/money/calendar";
import {
  applyCommand,
  type Actor,
  type CommandFacts,
  type CommandResult,
  type MoneyCommand,
  type MoneyEffects,
  type Posting,
} from "@storelah/shared/money/commands";
import type { RepeatSource, Sen } from "@storelah/shared/money/schedule";
import type { CommitmentRow, MoneyRow, PlanRow, RowAbout, SpendRow } from "@storelah/shared/money/values";
import type { MonthDay, Ymd } from "@storelah/shared/money/ymd";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { withTenant, type Tx } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { serverToday } from "./clock";
import { limitErrorMessage } from "@/lib/record-limits";
import { writeRecords } from "@/lib/record-write";

type Values = Record<string, unknown>;

/** The engine's tables, by what it calls them. `apps.config.engine.tables` names each one's collection key. */
export const ENGINE_TABLES = ["spending", "moneyIn", "commitments", "plan"] as const;
export type EngineTable = (typeof ENGINE_TABLES)[number];

/** `apps.config.engine` for the one engine there is. */
export type EngineConfig = { kind: "pay_month_money"; tables: Record<EngineTable, string> };

/**
 * The columns each table keeps, as the Expenses template makes them. A commitment's `day` is text: "25" or "last". The
 * Plan's `save` is the amount saved each pay month (revision 10); `keep`, its share in percent, is what a row from before
 * held until templates:upgrade converted it, and stays stored, read only while `save` is empty.
 */
export const MONEY_COLUMNS = {
  spending: { amount: "amount" },
  moneyIn: { what: "source", amount: "amount", date: "date" },
  commitments: { what: "what", amount: "amount", day: "day", from: "from", until: "until" },
  plan: { from: "from", save: "save", keep: "keep" },
} as const;

/**
 * The fields of `table` a capture model is shown (CHANGE and PICK, src/lib/ai/pipeline.ts): all of them, except an
 * upgraded Plan's `keep`. The plan counts in ringgit (`save`); `keep` is only the share a row from before held, still
 * stored and described in percent, so a spoken change of the plan must never see it and can only set `save`.
 */
export function modelFields<F extends { key: string }>(table: { key: string; app: { config: unknown }; fields: F[] }): F[] {
  if (engineOf(table.app.config)?.tables.plan !== table.key) return table.fields;
  return table.fields.filter((f) => f.key !== MONEY_COLUMNS.plan.keep);
}

/** A money app, as a command or a read needs it. */
export type MoneyApp = { tenantId: string; appId: string; tables: Record<EngineTable, string> };

/** The engine part of an app's config, or null when it has none the store can run. */
export function engineOf(config: unknown): EngineConfig | null {
  const engine = (config as { engine?: unknown } | null)?.engine as { kind?: unknown; tables?: unknown } | undefined;
  if (!engine || engine.kind !== "pay_month_money" || !engine.tables || typeof engine.tables !== "object") return null;
  const tables = engine.tables as Record<string, unknown>;
  if (!ENGINE_TABLES.every((name) => typeof tables[name] === "string")) return null;
  return { kind: "pay_month_money", tables: tables as Record<EngineTable, string> };
}

/** The app by its slug, or by its id, when it runs the money engine and holds its state, else null. */
export async function findMoneyApp(tx: Tx, tenantId: string, key: string, by: "slug" | "id" = "slug"): Promise<MoneyApp | null> {
  const [app] = await tx
    .select({ id: t.apps.id, config: t.apps.config, hasState: sql<boolean>`${t.apps.engineState} is not null` })
    .from(t.apps)
    .where(and(eq(t.apps.tenantId, tenantId), by === "id" ? eq(t.apps.id, key) : eq(t.apps.slug, key)))
    .limit(1);
  const engine = app?.hasState ? engineOf(app.config) : null;
  if (!app || !engine) return null;
  const keys = ENGINE_TABLES.map((name) => engine.tables[name]);
  const found = await tx
    .select({ id: t.collections.id, key: t.collections.key })
    .from(t.collections)
    .where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.appId, app.id), inArray(t.collections.key, keys)));
  const idOf = (key: string) => found.find((c) => c.key === key)?.id;
  if (keys.some((key) => !idOf(key))) return null;
  const tables = Object.fromEntries(ENGINE_TABLES.map((name) => [name, idOf(engine.tables[name])!])) as Record<EngineTable, string>;
  return { tenantId, appId: app.id, tables };
}

const lockKey = (appId: string) => sql`hashtextextended(${`money:${appId}`}, 0)`;

/** Holds the app's money for the rest of the transaction. The scheduled job takes the same lock, without waiting. */
export async function lockMoney(tx: Tx, appId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${lockKey(appId)})`);
}

/** The same lock, only when it is free: the scheduled job leaves a busy app to its next run. */
export async function tryLockMoney(tx: Tx, appId: string): Promise<boolean> {
  const { rows } = await tx.execute<{ got: boolean }>(sql`select pg_try_advisory_xact_lock(${lockKey(appId)}) as got`);
  return rows[0]?.got === true;
}

// ---- reading -------------------------------------------------------------------------------------------------------

const toSen = (value: unknown): Sen | null => (typeof value === "number" && Number.isFinite(value) ? Math.round(value * 100) : null);
const toRinggit = (amount: Sen | null): number | null => (amount === null ? null : amount / 100);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const dayText = (day: MonthDay): string => String(day);

/** "25" or "last" as the engine reads it. Anything else falls on the month's last day, as a missing day does. */
export function monthDayOf(value: unknown): MonthDay {
  const n = typeof value === "number" ? value : typeof value === "string" && /^\d{1,2}$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 31 ? n : "last";
}

/** A `repeat_sources` row as the engine reads it. */
export const repeatSourceOf = (s: typeof t.repeatSources.$inferSelect): RepeatSource => ({
  id: s.id,
  name: s.name,
  day: monthDayOf(s.day),
  startsPayMonth: s.startsPayMonth,
  steps: s.steps,
  until: s.until,
  nextNatural: s.nextNatural,
});

const localDay = sql<string>`to_char(${t.records.occurredAt} at time zone ${APP_TZ}, 'YYYY-MM-DD')`;

const commitmentOf = (id: string, data: Values): CommitmentRow => {
  const c = MONEY_COLUMNS.commitments;
  return {
    id,
    what: text(data[c.what]),
    amount: toSen(data[c.amount]),
    day: monthDayOf(data[c.day]),
    from: text(data[c.from]),
    until: text(data[c.until]) || null,
  };
};

/**
 * A Plan row as the engine reads it: its amount, and a row from before revision 10 its stored share too, which the
 * engine reads only while there is no amount (and a build from before revision 10 reads alone).
 */
export const planOf = (id: string, data: Values): PlanRow => {
  const p = MONEY_COLUMNS.plan;
  const keep = typeof data[p.keep] === "number" ? (data[p.keep] as number) : null;
  return { id, from: text(data[p.from]), save: toSen(data[p.save]), ...(keep === null ? {} : { keep }) };
};

/** Everything the engine reads about the app, in the caller's transaction. */
export async function readFacts(tx: Tx, app: MoneyApp, today: Ymd): Promise<CommandFacts> {
  const { tenantId, appId, tables } = app;
  const [row] = await tx.select({ state: t.apps.engineState }).from(t.apps).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.id, appId))).limit(1);
  if (!row?.state) throw new Error("A money app has no engine state");
  const state: EngineState = row.state;

  const sources = await tx.select().from(t.repeatSources).where(and(eq(t.repeatSources.tenantId, tenantId), eq(t.repeatSources.appId, appId)));
  const postings = await tx.select().from(t.repeatPostings).where(and(eq(t.repeatPostings.tenantId, tenantId), eq(t.repeatPostings.appId, appId)));
  const live = (collectionId: string) =>
    tx
      .select({ id: t.records.id, data: t.records.data, day: localDay, updatedAt: t.records.updatedAt })
      .from(t.records)
      .where(and(eq(t.records.tenantId, tenantId), eq(t.records.collectionId, collectionId)))
      // By entry number: with no order, Postgres moves a row it has just updated to the end, and My commitments with it.
      .orderBy(asc(t.records.seq));
  // One after another: a transaction is one connection.
  const moneyIn = await live(tables.moneyIn);
  const commitments = await live(tables.commitments);
  const plan = await live(tables.plan);
  const amount = sql`${t.records.data} -> ${MONEY_COLUMNS.spending.amount}::text`;
  const spending = await tx
    .select({
      day: localDay,
      amount: sql<string>`coalesce(sum(case when jsonb_typeof(${amount}) = 'number' then (${amount})::numeric end), 0)::text`,
    })
    .from(t.records)
    .where(and(eq(t.records.tenantId, tenantId), eq(t.records.collectionId, tables.spending)))
    // By position: the day's expression binds its zone as a parameter, so it can't be repeated.
    .groupBy(sql`1`);
  const trashed = await tx
    .select({ id: t.deletedRecords.id, collectionId: t.deletedRecords.collectionId, data: t.deletedRecords.data })
    .from(t.deletedRecords)
    .where(and(eq(t.deletedRecords.tenantId, tenantId), inArray(t.deletedRecords.collectionId, [tables.commitments, tables.plan])));

  const m = MONEY_COLUMNS.moneyIn;
  const postedAs = new Map(postings.map((p) => [p.recordId, p]));
  const sourceOf = new Map(sources.map((s) => [s.id, s]));
  /** Who added a row and when it last changed, for its calendar card. A one-off beside a row is a person's. */
  const aboutOf = (recordId: string, updatedAt: Date): RowAbout => {
    const posting = postedAs.get(recordId);
    const source = posting ? sourceOf.get(posting.sourceId) : undefined;
    const edited = localIso(APP_TZ, updatedAt).slice(0, 16);
    if (posting?.kind === "repeat") return { by: "app", edited, ...(source ? { repeats: monthDayOf(source.day) } : {}), ...(source?.startsPayMonth ? { salary: true } : {}) };
    if (posting?.kind === "topup") return { by: "app", edited, ...(source ? { addedTo: source.name } : {}) };
    return { by: "you", edited };
  };
  return {
    today,
    state,
    sources: sources.map(repeatSourceOf),
    moneyIn: moneyIn.map((r): MoneyRow => ({ id: r.id, what: text(r.data[m.what]), amount: toSen(r.data[m.amount]), date: r.day, about: aboutOf(r.id, r.updatedAt) })),
    spending: spending.map((r): SpendRow => ({ date: r.day, amount: Math.round(Number(r.amount) * 100) })),
    commitments: commitments.map((r) => commitmentOf(r.id, r.data)),
    plan: plan.map((r) => planOf(r.id, r.data)),
    postings: postings.map((p): Posting => ({ recordId: p.recordId, sourceId: p.sourceId, natural: p.natural, kind: p.kind, of: p.ofRecord })),
    trashed: {
      commitments: trashed.filter((r) => r.collectionId === tables.commitments).map((r) => commitmentOf(r.id, r.data)),
      plan: trashed.filter((r) => r.collectionId === tables.plan).map((r) => planOf(r.id, r.data)),
    },
  };
}

/** The app's facts for its screens, read from one snapshot, or null when the app isn't a money app of this tenant. */
export async function loadMoney(tenantId: string, slug: string, today: Ymd = serverToday()): Promise<CommandFacts | null> {
  return withTenant(
    tenantId,
    async (tx) => {
      const app = await findMoneyApp(tx, tenantId, slug);
      return app ? readFacts(tx, app, today) : null;
    },
    { isolation: "repeatable read" },
  );
}

// ---- writing -------------------------------------------------------------------------------------------------------

const commitmentData = (row: Partial<Omit<CommitmentRow, "id">>): Values => {
  const c = MONEY_COLUMNS.commitments;
  const data: Values = {};
  if ("what" in row) data[c.what] = row.what;
  if ("amount" in row) data[c.amount] = toRinggit(row.amount ?? null);
  if ("day" in row && row.day !== undefined) data[c.day] = dayText(row.day);
  if ("from" in row) data[c.from] = row.from;
  if ("until" in row) data[c.until] = row.until ?? null;
  return data;
};

const planData = (row: Partial<Omit<PlanRow, "id">>): Values => {
  const data: Values = {};
  if ("from" in row) data[MONEY_COLUMNS.plan.from] = row.from;
  if ("save" in row) data[MONEY_COLUMNS.plan.save] = toRinggit(row.save ?? null);
  return data;
};

/** Who a write is for: a person or Claude through a command, or the app itself (the scheduled job). */
export type Writer = Actor | "app";

/** Where a row added by the engine came from: the app's own, or the one-off a person or Claude put beside a row. */
const sourceOf = (kind: Posting["kind"], actor: Writer) => (kind !== "beside" ? "app" : actor === "claude" ? "mcp" : "form");

/**
 * Writes a command's effects, in the caller's transaction, which must be actor `app` and hold the app's lock. Returns
 * the ids the new rows were given, by their `ref`.
 */
export async function writeEffects(tx: Tx, app: MoneyApp, effects: MoneyEffects, actor: Writer): Promise<Map<string, string>> {
  const { tenantId, appId, tables } = app;
  const who = { tenantId };
  const ids = new Map<string, string>();

  // Sources first, as postings point at them. Gone and stopped ones before the rest, so a new starter or a name used
  // again never meets the one it replaces in the partial uniques.
  for (const effect of effects.sources) {
    if (effect.op === "delete") await tx.delete(t.repeatSources).where(and(eq(t.repeatSources.tenantId, tenantId), eq(t.repeatSources.id, effect.id)));
  }
  const sets = effects.sources.flatMap((effect) => (effect.op === "set" ? [effect] : []));
  for (const { source, nextDue } of [...sets.filter((e) => e.source.until), ...sets.filter((e) => !e.source.until)]) {
    const values = {
      name: source.name,
      nameKey: source.name.trim().toLowerCase(),
      day: dayText(source.day),
      startsPayMonth: source.startsPayMonth,
      steps: [...source.steps],
      until: source.until,
      nextNatural: source.nextNatural,
      nextDue,
    };
    await tx
      .insert(t.repeatSources)
      .values({ id: source.id, tenantId, appId, ...values })
      .onConflictDoUpdate({ target: t.repeatSources.id, set: values });
  }

  for (const row of effects.inserts) {
    const id = randomUUID();
    ids.set(row.ref, id);
    if (row.table === "moneyIn") {
      const m = MONEY_COLUMNS.moneyIn;
      const data = { [m.what]: row.what, [m.amount]: toRinggit(row.amount), [m.date]: row.date };
      await writeRecords(tx, who, { op: "insert", rows: [{ id, collectionId: tables.moneyIn, data, source: sourceOf(row.posting.kind, actor) }] });
      const { sourceId, natural, kind, of } = row.posting;
      await tx.insert(t.repeatPostings).values({ recordId: id, tenantId, appId, sourceId, natural, kind, ofRecord: of });
    } else {
      // Each reads only its own columns, so the row's ref and table stay out.
      const data = row.table === "commitments" ? commitmentData(row) : planData(row);
      await writeRecords(tx, who, { op: "insert", rows: [{ id, collectionId: tables[row.table], data, source: "app" }] });
    }
  }

  for (const patch of effects.patches) {
    const [stored] = await tx.select({ data: t.records.data }).from(t.records).where(and(eq(t.records.tenantId, tenantId), eq(t.records.id, patch.id))).limit(1);
    if (!stored) continue;
    const change =
      patch.table === "moneyIn" ? { [MONEY_COLUMNS.moneyIn.date]: patch.date } : patch.table === "commitments" ? commitmentData(patch) : planData(patch);
    await writeRecords(tx, who, { op: "patch", id: patch.id, data: { ...stored.data, ...change }, keepLinks: true });
  }

  if (effects.deletes.length) {
    const batchId = randomUUID();
    for (const table of ["commitments", "plan"] as const) {
      const gone = effects.deletes.filter((ref) => ref.table === table).map((ref) => ref.id);
      if (gone.length) await writeRecords(tx, who, { op: "trash", collectionId: tables[table], ids: gone, batchId });
    }
  }
  if (effects.restores.length) {
    const back = await tx
      .delete(t.deletedRecords)
      .where(and(eq(t.deletedRecords.tenantId, tenantId), inArray(t.deletedRecords.id, effects.restores.map((ref) => ref.id))))
      .returning();
    if (back.length) await writeRecords(tx, who, { op: "restore", rows: back });
  }

  if (effects.state) await tx.update(t.apps).set({ engineState: effects.state }).where(and(eq(t.apps.tenantId, tenantId), eq(t.apps.id, appId)));

  if (effects.notices.length) {
    await tx.insert(t.notices).values(
      effects.notices.map((notice) =>
        notice.kind === "claude_changed"
          ? { tenantId, appId, kind: notice.kind, payload: { what: notice.what }, actor: notice.actor }
          : { tenantId, appId, kind: notice.kind, recordId: ids.get(notice.ref) ?? null, actor: notice.actor },
      ),
    );
  }
  return ids;
}

/**
 * Claude added, changed or deleted a row of an open table, in the caller's transaction: on an app that runs the money
 * engine, that posts "Claude changed …" with the table's name. An app without one (Gym, To-do) posts nothing.
 */
export async function noteClaudeChange(tx: Tx, tenantId: string, collectionId: string): Promise<void> {
  const [col] = await tx
    .select({ appId: t.apps.id, label: t.collections.label, config: t.apps.config })
    .from(t.collections)
    .innerJoin(t.apps, eq(t.apps.id, t.collections.appId))
    .where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId)))
    .limit(1);
  if (!col || !engineOf(col.config)) return;
  await tx.insert(t.notices).values({ tenantId, appId: col.appId, kind: "claude_changed", payload: { what: col.label }, actor: "claude" });
}

/** A command's outcome: whether it wrote anything, and what `deleteRow` says recounts. A refusal is in her words. */
export type CommandOutcome = { ok: true; changed: boolean; recounts?: readonly string[]; rows: readonly string[] } | { ok: false; refusal: string };

const writesNothing = ({ inserts, patches, deletes, restores, sources, state, notices }: MoneyEffects) =>
  inserts.length + patches.length + deletes.length + restores.length + sources.length + notices.length === 0 && !state;

/**
 * Runs a command a person or Claude gave on the app, or null when the app isn't a money app of this tenant. Asked
 * again, the facts already say so and nothing is written.
 */
export async function runCommand(tenantId: string, slug: string, command: MoneyCommand, actor: Actor, today: Ymd = serverToday()): Promise<CommandOutcome | null> {
  try {
    return await withTenant(
      tenantId,
      async (tx) => {
        const app = await findMoneyApp(tx, tenantId, slug);
        if (!app) return null;
        await lockMoney(tx, app.appId);
        const result: CommandResult = applyCommand(await readFacts(tx, app, today), command, actor);
        if (!result.ok) return { ok: false, refusal: result.refusal };
        const changed = !writesNothing(result.effects);
        const rows: string[] = [];
        if (changed) {
          const added = await writeEffects(tx, app, result.effects, actor);
          rows.push(...added.values(), ...result.effects.patches.map((p) => p.id), ...result.effects.restores.map((r) => r.id));
          // The command passed the audit, so a source the scheduled job held for a failed one can go again.
          await tx
            .update(t.repeatSources)
            .set({ heldReason: null, retryAt: null, attempts: 0 })
            .where(and(eq(t.repeatSources.tenantId, tenantId), eq(t.repeatSources.appId, app.appId), eq(t.repeatSources.heldReason, "audit_failed")));
        }
        return { ok: true, changed, rows, ...(result.recounts ? { recounts: result.recounts } : {}) };
      },
      { actor: "app" },
    );
  } catch (e) {
    // A full table is said as it is, and nothing was written.
    const refused = limitErrorMessage(e);
    if (refused) return { ok: false, refusal: refused };
    throw e;
  }
}
