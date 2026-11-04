/**
 * Money the app adds by itself, asked about before a capture adds it again. A repeating source (repeat_sources) writes
 * its Money in rows on its own day, so "Salary masuk" said or typed would count the salary twice. A capture whose Money
 * in row is named like one of the app's sources, dated in a pay month that source comes in, is held to ask first
 * (src/lib/ai/pipeline.ts): never changed or dropped, and confirming saves it as it was read. Amounts play no part.
 *
 * Only captures are asked about: a row a person adds in Data, and Claude's add_entry, are saved as they are.
 */
import { pmInfo, pmOf } from "@storelah/shared/money/calendar";
import { landsOn, occurrences } from "@storelah/shared/money/schedule";
import { addDays, type Ymd } from "@storelah/shared/money/ymd";
import { isDay } from "@storelah/shared/records/period-preset";
import { and, eq } from "drizzle-orm";
import { withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { engineOf, MONEY_COLUMNS, repeatSourceOf } from "./store";

/** What a held capture records of the source it is named like (`decision.repeatsAlready`). */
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

/**
 * The first source of the app a capture's Money in rows are named like, in the pay month of the row's date (today when
 * it has none), or null: the table isn't a money app's Money in, no row is named like a source, or the source comes to
 * nothing in that pay month.
 */
export async function repeatsAlready(tenantId: string, collectionId: string, rows: readonly Record<string, unknown>[], today: Ymd): Promise<RepeatsAlready | null> {
  return withTenant(tenantId, async (tx) => {
    const [found] = await tx
      .select({ key: t.collections.key, appId: t.apps.id, config: t.apps.config, state: t.apps.engineState })
      .from(t.collections)
      .innerJoin(t.apps, eq(t.apps.id, t.collections.appId))
      .where(and(eq(t.collections.tenantId, tenantId), eq(t.collections.id, collectionId)))
      .limit(1);
    const engine = found ? engineOf(found.config) : null;
    if (!found?.state || !engine || engine.tables.moneyIn !== found.key) return null;
    const state = found.state;
    const sources = (await tx.select().from(t.repeatSources).where(and(eq(t.repeatSources.tenantId, tenantId), eq(t.repeatSources.appId, found.appId)))).map(repeatSourceOf);
    const m = MONEY_COLUMNS.moneyIn;
    for (const row of rows) {
      const what = typeof row[m.what] === "string" ? (row[m.what] as string) : "";
      const named = sourcesNamed(sources, what);
      if (!named.length) continue;
      const date = typeof row[m.date] === "string" && isDay(row[m.date] as string) ? (row[m.date] as Ymd) : today;
      const pm = pmOf(state, date);
      if (pm === null) continue;
      const { from, to } = pmInfo(state, pm);
      // Natural dates a little either side: a moved start lands a starter's row off its natural date.
      const comes = named.find((source) => occurrences(source, state, addDays(from, -40), addDays(to, 40)).some((natural) => {
        const lands = landsOn(source, state, natural);
        return lands >= from && lands <= to;
      }));
      if (comes) return { sourceId: comes.id, name: comes.name, payday: comes.startsPayMonth };
    }
    return null;
  });
}
