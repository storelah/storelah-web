/**
 * Money the app adds by itself, asked about before a capture adds it again. A repeating source (repeat_sources) writes
 * its Money in rows on its own day, so "Salary masuk" or "gaji masuk" said or typed would count the salary twice. A
 * capture's Money in row is held to ask first (src/lib/ai/pipeline.ts) when, in a pay month the source comes in, the row
 * is named like it, or, named like no source at all, the model says it is the same income as one of the sources that
 * come in that row's pay month, in whatever language or words (src/lib/ai/same-income.ts). There are no lists of
 * synonyms here: a row named like a source is found by its words, and meaning is left to the model.
 *
 * This only ever holds. A row is never changed or dropped, and confirming saves it as it was read. Amounts play no part.
 * The model's answer counts only when it is one of the names it was offered, ignoring case. No source coming that month
 * means no call, and a failed or late answer, or no AI configured, means no hold: the row saves as if nothing was asked.
 * The call runs after the database transaction has closed.
 *
 * Only captures are asked about: a row a person adds in Data, and Claude's add_entry, are saved as they are.
 */
import { pmInfo, pmOf, type EngineState } from "@storelah/shared/money/calendar";
import { landsOn, occurrences, type RepeatSource } from "@storelah/shared/money/schedule";
import { addDays, type Ymd } from "@storelah/shared/money/ymd";
import { isDay } from "@storelah/shared/records/period-preset";
import { and, eq } from "drizzle-orm";
import { SAME_INCOME_TIMEOUT_MS, type SameIncome } from "@/lib/ai/same-income";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { failureCode, warnStage } from "@/lib/ingest/capture-log";
import { engineOf, MONEY_COLUMNS, repeatSourceOf } from "./store";

/** What a held capture records of the source it is taken for (`decision.repeatsAlready`). */
export type RepeatsAlready = { sourceId: string; name: string; payday: boolean };

/** The words of a name, in lower case: letters and digits of any script. */
const words = (name: string): string[] => name.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * The sources a row's name is like: every word of the source's name is in the row's ("Salary masuk" for Salary), or
 * every word of the row's is in the source's ("Rental" for Rental from Ali). Whole words, any case.
 */
export function sourcesNamed<S extends { name: string }>(sources: readonly S[], what: string): S[] {
  const said = words(what);
  if (!said.length) return [];
  return sources.filter((source) => {
    const own = words(source.name);
    return own.length > 0 && (own.every((w) => said.includes(w)) || said.every((w) => own.includes(w)));
  });
}

/** The sources that come to something in the pay month of `date`: none when it is in no pay month. */
function comingIn(sources: readonly RepeatSource[], state: EngineState, date: Ymd): RepeatSource[] {
  const pm = pmOf(state, date);
  if (pm === null) return [];
  const { from, to } = pmInfo(state, pm);
  // Natural dates a little either side: a moved start lands a starter's row off its natural date.
  return sources.filter((source) => occurrences(source, state, addDays(from, -40), addDays(to, 40)).some((natural) => {
    const lands = landsOn(source, state, natural);
    return lands >= from && lands <= to;
  }));
}

/** The offered source the model says this money is. Anything but one of their names is no match, and so is no answer. */
async function askedSource(what: string, offered: readonly RepeatSource[], ask: SameIncome, onFailure: (e: unknown) => void): Promise<RepeatSource | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DOMException("no answer in time", "TimeoutError")), SAME_INCOME_TIMEOUT_MS);
  });
  try {
    const answer = await Promise.race([ask(what, offered.map((source) => source.name)), late]);
    return offered.find((source) => source.name.toLowerCase() === answer?.toLowerCase()) ?? null;
  } catch (e) {
    onFailure(e);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The source a capture's Money in rows are money from, or null. By its words first, in any row, in a pay month it comes
 * in; a row named like a source that doesn't come that month is settled, not asked about. Then the model, once for each
 * row named like no source, offered that row's pay month's sources. Takes no connection, so a stalled model holds none.
 */
export async function repeatingSourceOf(sources: readonly RepeatSource[], state: EngineState, rows: readonly Record<string, unknown>[], today: Ymd, ask: SameIncome, onFailure: (e: unknown) => void): Promise<RepeatsAlready | null> {
  const held = (source: RepeatSource): RepeatsAlready => ({ sourceId: source.id, name: source.name, payday: source.startsPayMonth });
  const m = MONEY_COLUMNS.moneyIn;
  const unnamed: { what: string; coming: RepeatSource[] }[] = [];
  for (const row of rows) {
    const what = typeof row[m.what] === "string" ? (row[m.what] as string) : "";
    if (!words(what).length) continue;
    const date = typeof row[m.date] === "string" && isDay(row[m.date] as string) ? (row[m.date] as Ymd) : today;
    const coming = comingIn(sources, state, date);
    const named = sourcesNamed(sources, what);
    const comes = named.find((source) => coming.includes(source));
    if (comes) return held(comes);
    if (!named.length && coming.length) unnamed.push({ what, coming });
  }
  const asked = await Promise.all(unnamed.map(({ what, coming }) => askedSource(what, coming, ask, onFailure)));
  const same = asked.find((source) => source !== null);
  return same ? held(same) : null;
}

/**
 * The source of the app a capture's Money in rows are money from (repeatingSourceOf), or null, also when the table isn't
 * a money app's Money in. The transaction only loads the app; the model is asked once it has closed.
 */
export async function repeatsAlready(tenantId: string, collectionId: string, rows: readonly Record<string, unknown>[], today: Ymd, ask: SameIncome, captureId?: string): Promise<RepeatsAlready | null> {
  const app = await withTenant(tenantId, async (tx) => {
    const [found] = await tx
      .select({ key: t.collections.key, appId: t.apps.id, config: t.apps.config, state: t.apps.engineState })
      .from(t.collections)
      .innerJoin(t.apps, eq(t.apps.id, t.collections.appId))
      .where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId)))
      .limit(1);
    const engine = found ? engineOf(found.config) : null;
    if (!found?.state || !engine || engine.tables.moneyIn !== found.key) return null;
    const sources = (await tx.select().from(t.repeatSources).where(and(eq(t.repeatSources.tenantId, tenantId), eq(t.repeatSources.appId, found.appId)))).map(repeatSourceOf);
    return { state: found.state, sources };
  });
  if (!app) return null;
  // The reason only (a timeout, a refused key): the prompt carries the person's words and their sources' names.
  return repeatingSourceOf(app.sources, app.state, rows, today, ask, (e) => warnStage("same_income", { tenantId, captureId }, { reason: failureCode(e) }));
}
