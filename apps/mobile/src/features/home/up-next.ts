// What Home's apps page reads (`poc.html` v70 dfItems, appsGrid), from what the phone already has:
//
//  - Up next's items (useUpNext): Home's lines from GET /api/home/now (the templates' notification rules) with each money
//    app's figures for today, worked out by the shared engine from its facts (GET /api/apps/:slug/money), put in Up
//    next's order and words by the shared `upNextItems`, less what a reminder hides (store/up-next.ts). They wait for
//    every money app's facts on their way, so a card never swaps under her as they land. A hidden item comes back on
//    its own once its time is up.
//  - Ticking a to-do from Home (useTickDue): the app's one tick path (useUpdateRecord with intent "tick", the to-do's
//    done flag as records/mark-done.ts writes it), its line off Home at once, a "Done" toast with Undo.
//  - To-do's card (useNearestDay): the nearest day from today on with something to do, and its to-dos. Today's or
//    tomorrow's are Home's own lines; past those, each list's open to-dos read soonest first.
import { useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";
import { today as todayValues, type MoneyFacts } from "@storelah/shared/money/values";
import { addDays } from "@storelah/shared/money/ymd";
import { fillWords, itemOf, notifyTable } from "@storelah/shared/notify/evaluate";
import { notifyOf, type DueRule } from "@storelah/shared/notify/rules";
import {
  nearestDay,
  nextReturn,
  shownItems,
  tickOf,
  upNextItems,
  type UpNextItem,
  type UpNextMoney,
  type UpNextTick,
} from "@storelah/shared/notify/up-next";
import { donePatch, flagItem, flagRule, undonePatch } from "@storelah/shared/records/mark-done";

import { useFlowToast } from "@/features/numbers/FlowToast";
import { apiFetch, failureText } from "@/lib/api/client";
import { useApps } from "@/lib/api/queries/apps";
import { useHomeNow, type HomeNowResponse } from "@/lib/api/queries/home";
import { qk } from "@/lib/api/queries/keys";
import { moneyFactsQuery } from "@/lib/api/queries/money";
import { usePendingTicks, useUpdateRecord } from "@/lib/api/queries/records";
import { useUpNextHidden } from "@/store/up-next";
import { haptic } from "@/ui/haptics";

type App = ResponseOf<"apps">["apps"][number];
const NO_APPS: App[] = [];

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** Whether an app runs the money engine (its frozen config keeps `engine`). */
export const runsEngine = (app: Pick<App, "config">) => isObject(app.config) && isObject(app.config.engine);

/** The clock Up next reads, moved on when the soonest hidden item is due back so it shows again on its own. */
function useReturnClock(hidden: Record<string, number>): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const next = nextReturn(hidden, Date.now());
    if (next === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [hidden, now]);
  return now;
}

/** Up next's items, in order and in its words; null until Home's lines, and each money app's facts on their way, are read. */
export function useUpNext(): UpNextItem[] | null {
  const apps = useApps().data?.apps ?? NO_APPS;
  const home = useHomeNow({ enabled: apps.length > 0 });
  const engines = useMemo(() => apps.filter(runsEngine), [apps]);
  // Each money app's facts, combined into one list that only changes when one of them does, and whether any is still on
  // its way (one that failed, or waits for the network, is left out rather than waited for).
  const combine = useCallback(
    (results: { data?: MoneyFacts; isLoading: boolean }[]) => ({
      facts: results.map((r) => r.data),
      waiting: results.some((r) => r.isLoading),
    }),
    [],
  );
  const { facts, waiting } = useQueries({ queries: engines.map((a) => moneyFactsQuery(a.slug)), combine });
  const money = useMemo<UpNextMoney[]>(
    () =>
      engines.flatMap((app, i) => {
        const f = facts[i];
        return f ? [{ appSlug: app.slug, appName: app.name, now: todayValues(f) }] : [];
      }),
    [engines, facts],
  );
  const hidden = useUpNextHidden((s) => s.hidden);
  const clock = useReturnClock(hidden);
  const lines = home.data?.entries;
  return useMemo(
    () => (lines && !waiting ? shownItems(upNextItems(lines, money), hidden, clock) : null),
    [lines, waiting, money, hidden, clock],
  );
}

/** A to-do to tick: its entry, the table it's in, and its yes or no. */
export type Tickable = UpNextTick;

/** A to-do of To-do's far days (useNearestDay's read of its lists). */
type FarRow = { id: string; date: string | null; time: string | null; done: boolean; title: string; tick: Tickable };

/**
 * Marks a to-do done or not at once in To-do's far days' reads, so its card moves on in the same step as Home's lines
 * do (useUpdateRecord's onMutate); returns how to put them back when the server refuses. The change's own settling
 * reads them again (they're under `homeNow`).
 */
function markFar(client: QueryClient, id: string, done: boolean): () => void {
  const before = client.getQueriesData<FarRow[]>({ queryKey: qk.homeNearestAll });
  void client.cancelQueries({ queryKey: qk.homeNearestAll });
  client.setQueriesData<FarRow[]>({ queryKey: qk.homeNearestAll }, (rows) =>
    rows?.map((r) => (r.id === id ? { ...r, done } : r)),
  );
  return () => {
    for (const [key, rows] of before) client.setQueryData(key, rows);
  };
}

/**
 * Ticks a to-do through the app's one tick path, its done flag as its widgets write it, and says "Done" with Undo in
 * the same step, as the app's own ticks do (TreeCard toggleDone). It leaves Home at once (useUpdateRecord's onMutate,
 * markFar) and comes back if the server refuses, with the refusal said. Resolves once the write has settled.
 */
export function useTickDue(): (tick: Tickable) => Promise<void> {
  const client = useQueryClient();
  const { mutateAsync } = useUpdateRecord();
  const say = useFlowToast((s) => s.say);
  return useCallback(
    ({ recordId, collectionId, field }: Tickable) => {
      const rule = flagRule({ doneField: field });
      if (!rule) return Promise.resolve();
      const refused = (e: unknown) => {
        haptic.error();
        say(failureText(e));
      };
      const write = async (done: boolean) => {
        const data = done ? donePatch(rule) : undonePatch(rule);
        const putBack = markFar(client, recordId, done);
        try {
          await mutateAsync({ id: recordId, collectionId, data, item: flagItem(rule, data), intent: "tick" });
        } catch (e) {
          putBack();
          throw e;
        }
      };
      const ticked = write(true).catch(refused);
      say("Done", () => void write(false).catch(refused));
      return ticked;
    },
    [client, mutateAsync, say],
  );
}

type Lines = HomeNowResponse["entries"];

/** A to-do as To-do's card shows it: its title, and how to tick it. */
export type DayTodo = { id: string; title: string; tick: Tickable };
export type NearestDay = { day: string; todos: DayTodo[] } | null;

/** The rule that reads the app's lists (its first `due` rule over tables), for the fields a to-do has. */
type ListRule = DueRule & { from: { tables: string[]; date: string; time?: string; done?: string } };
const listRule = (app: App): ListRule | null => {
  const rule = notifyOf(app.config)?.rules.find((r) => r.kind === "due" && "tables" in r.from);
  return rule && rule.kind === "due" && "tables" in rule.from ? (rule as ListRule) : null;
};

/** At most this many pages of a list are read past its overdue to-dos, which come first, to reach today. */
const FAR_PAGES = 5;

/** A list's open to-dos soonest first, page after page until one is due today or later (or undated). */
async function farRows(c: App["collections"][number], rule: ListRule, done: string, today: string): Promise<FarRow[]> {
  const { date, time } = rule.from;
  const table = notifyTable(c);
  const text = (v: unknown) => (typeof v === "string" ? v : null);
  const out: FarRow[] = [];
  let cursor: string | null = null;
  for (let n = 0; n < FAR_PAGES; n++) {
    const page: ResponseOf<"collectionRows"> = await apiFetch(
      routes.collectionRows(c.id, { f: [`${done}:false`], sort: `${date}:asc`, cursor }),
    );
    for (const r of page.rows) {
      out.push({
        id: r.id,
        date: text(r.data[date]),
        time: time ? text(r.data[time]) : null,
        done: r.data[done] === true,
        title: fillWords(rule.subject, { item: itemOf(r, table) }),
        tick: { recordId: r.id, collectionId: c.id, field: done },
      });
    }
    const last = out.at(-1)?.date;
    if (!page.nextCursor || !last || last.slice(0, 10) >= today) break;
    cursor = page.nextCursor;
  }
  return out;
}

/**
 * To-do's card: the nearest day from `today` on with a to-do still to do, never an overdue one. Today's and tomorrow's
 * are Home's own lines (tomorrow's show once today's are done); past those, each of its lists is read for its open
 * to-dos soonest first, and the earliest day ahead is the one. Undefined while it's still being worked out.
 */
export function useNearestDay(app: App | undefined, lines: Lines | undefined, today: string): NearestDay | undefined {
  // Home's own lines for it, each something to tick: today's, or tomorrow's once today's are done (the rules' `unless`).
  const near = useMemo(() => {
    const own = app && lines ? lines.filter((l) => l.appSlug === app.slug && !l.late && tickOf(l)) : [];
    const todays = own.filter((l) => l.kind === "today");
    return todays.length ? todays : own;
  }, [app, lines]);
  const rule = useMemo(() => (app ? listRule(app) : null), [app]);
  const done = rule?.from.done;
  const later = !!app && !!lines && near.length === 0 && !!rule;
  const tables = useMemo(
    () => (app && rule ? app.collections.filter((c) => rule.from.tables.includes(c.key)) : []),
    [app, rule],
  );
  // A far day's read can start while a tick is on its way (today's last line has just left for it), so what it finds
  // leaves out the to-dos still being ticked.
  const ticking = usePendingTicks();
  const reads = useQuery({
    queryKey: qk.homeNearest(app?.slug ?? "", today),
    enabled: later && tables.length > 0,
    queryFn: async () =>
      rule && done ? (await Promise.all(tables.map((c) => farRows(c, rule, done, today)))).flat() : [],
  });
  return useMemo(() => {
    if (!app || !lines) return undefined;
    if (near.length) {
      return {
        day: near[0].kind === "today" ? today : addDays(today, 1),
        todos: near.flatMap((l) => {
          const tick = tickOf(l);
          return tick ? [{ id: tick.recordId, title: l.subject, tick }] : [];
        }),
      };
    }
    if (!later) return null;
    if (!reads.data) return reads.isError ? null : undefined;
    const found = nearestDay(
      reads.data.filter((r) => !ticking.includes(r.id)),
      today,
    );
    return found
      ? { day: found.day, todos: found.rows.map((r) => ({ id: r.id, title: r.title, tick: r.tick })) }
      : null;
  }, [app, lines, near, later, reads.data, reads.isError, ticking, today]);
}
