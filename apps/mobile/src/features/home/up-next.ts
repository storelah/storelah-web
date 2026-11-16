// What Home's apps page reads (`poc.html` v70 dfItems, appsGrid), from what the phone already has:
//
//  - Up next's items (useUpNext): Home's lines from GET /api/home/now (the templates' notification rules) with each money
//    app's figures for today, worked out by the shared engine from its facts (GET /api/apps/:slug/money), put in Up
//    next's order and words by the shared `upNextItems`, less what a reminder hides (store/up-next.ts). A hidden item
//    comes back on its own once its time is up.
//  - Ticking a to-do from Home (useTickDue): the app's one tick path (useUpdateRecord with intent "tick"), its line off
//    Home at once, a "Done" toast with Undo.
//  - To-do's card (useNearestDay): the nearest day from today on with something to do, and its to-dos. Today's or
//    tomorrow's are Home's own lines; past those, each list's open to-dos read soonest first.
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";
import { today as todayValues, type MoneyFacts } from "@storelah/shared/money/values";
import { addDays } from "@storelah/shared/money/ymd";
import { fillWords } from "@storelah/shared/notify/evaluate";
import type { DueRule, NotifyConfig } from "@storelah/shared/notify/rules";
import {
  nearestDay,
  nextReturn,
  shownItems,
  upNextItems,
  type UpNextItem,
  type UpNextMoney,
} from "@storelah/shared/notify/up-next";

import { useFlowToast } from "@/features/numbers/FlowToast";
import { apiFetch, failureText } from "@/lib/api/client";
import { useApps } from "@/lib/api/queries/apps";
import { useHomeNow, type HomeNowResponse } from "@/lib/api/queries/home";
import { qk } from "@/lib/api/queries/keys";
import { moneyFactsQuery } from "@/lib/api/queries/money";
import { useUpdateRecord } from "@/lib/api/queries/records";
import { useUpNextHidden } from "@/store/up-next";
import { haptic } from "@/ui/haptics";

type App = ResponseOf<"apps">["apps"][number];
const NO_APPS: App[] = [];

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** Whether an app runs the money engine (its frozen config keeps `engine`). */
export const runsEngine = (app: Pick<App, "config">) => isObject(app.config) && isObject(app.config.engine);
/** An app's notification rules, as its config keeps them. */
const notifyOf = (app: Pick<App, "config">): NotifyConfig | null =>
  isObject(app.config) && isObject(app.config.notify) ? (app.config.notify as NotifyConfig) : null;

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

/** Up next's items, in order and in its words; null until Home's lines are read. */
export function useUpNext(): {
  items: UpNextItem[] | null;
  isError: boolean;
  refetch: () => void;
} {
  const apps = useApps().data?.apps ?? NO_APPS;
  const home = useHomeNow({ enabled: apps.length > 0 });
  const engines = useMemo(() => apps.filter(runsEngine), [apps]);
  // Each money app's facts, combined into one list that only changes when one of them does.
  const combine = useCallback((results: { data?: MoneyFacts }[]) => results.map((r) => r.data), []);
  const facts = useQueries({ queries: engines.map((a) => moneyFactsQuery(a.slug)), combine });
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
  const items = useMemo(
    () => (lines ? shownItems(upNextItems(lines, money), hidden, clock) : null),
    [lines, money, hidden, clock],
  );
  const { refetch } = home;
  return { items, isError: home.isError && !home.data, refetch: useCallback(() => void refetch(), [refetch]) };
}

/** A to-do to tick: its entry, its yes or no, and its table when it's known (else it's read by the entry's id). */
export type Tickable = { recordId: string; field: string; collectionId?: string };

/**
 * Ticks a to-do through the app's one tick path, then says "Done" with Undo. Its line leaves Home at once
 * (useUpdateRecord's onMutate) and comes back if the server refuses, with the refusal said.
 */
export function useTickDue(): (tick: Tickable) => Promise<void> {
  const client = useQueryClient();
  const { mutateAsync } = useUpdateRecord();
  const say = useFlowToast((s) => s.say);
  return useCallback(
    async ({ recordId, field, collectionId }: Tickable) => {
      const refused = (e: unknown) => {
        haptic.error();
        say(failureText(e));
      };
      try {
        const col =
          collectionId ??
          (
            await client.fetchQuery({
              queryKey: qk.recordWhere(recordId),
              queryFn: () => apiFetch<ResponseOf<"recordGet">>(routes.record(recordId)),
              staleTime: Infinity,
            })
          ).collectionId;
        const write = (to: boolean) =>
          mutateAsync({ id: recordId, collectionId: col, data: { [field]: to }, item: { done: to }, intent: "tick" });
        await write(true);
        say("Done", () => void write(false).catch(refused));
      } catch (e) {
        refused(e);
      }
    },
    [client, mutateAsync, say],
  );
}

type Lines = HomeNowResponse["entries"];

/** A to-do as To-do's card shows it: its title, and how to tick it. */
export type DayTodo = { id: string; title: string; tick: Tickable };
export type NearestDay = { day: string; todos: DayTodo[] } | null;

/** The rule that reads the app's lists (its first `due` rule over tables), for the fields a to-do has. */
const listRule = (app: App): (DueRule & { from: { tables: string[] } }) | null => {
  const rule = notifyOf(app)?.rules.find((r) => r.kind === "due" && "tables" in r.from);
  return rule && rule.kind === "due" && "tables" in rule.from
    ? (rule as DueRule & { from: { tables: string[] } })
    : null;
};

/**
 * To-do's card: the nearest day from `today` on with a to-do still to do, never an overdue one. Today's and tomorrow's
 * are Home's own lines (tomorrow's show once today's are done); past those, each of its lists is read for its open
 * to-dos soonest first, and the earliest day ahead is the one. Undefined while it's still being worked out.
 */
export function useNearestDay(app: App | undefined, lines: Lines | undefined, today: string): NearestDay | undefined {
  // Home's own lines for it: today's, or tomorrow's once today's are done (the rules' `unless`).
  const near = useMemo(() => {
    const own = app && lines ? lines.filter((l) => l.appSlug === app.slug && !l.late && l.recordId && l.doneField) : [];
    const todays = own.filter((l) => l.kind === "today");
    return todays.length ? todays : own;
  }, [app, lines]);
  const rule = useMemo(() => (app ? listRule(app) : null), [app]);
  const later = !!app && !!lines && near.length === 0 && !!rule;
  const tables = useMemo(
    () => (app && rule ? app.collections.filter((c) => rule.from.tables.includes(c.key)) : []),
    [app, rule],
  );
  const reads = useQuery({
    queryKey: qk.homeNearest(app?.slug ?? "", today),
    enabled: later && tables.length > 0,
    queryFn: async () => {
      if (!rule) return [];
      const { date, time, done } = rule.from as { date: string; time?: string; done?: string };
      const pages = await Promise.all(
        tables.map((c) =>
          apiFetch<ResponseOf<"collectionRows">>(
            routes.collectionRows(c.id, { f: done ? [`${done}:false`] : undefined, sort: `${date}:asc` }),
          ).then((page) =>
            page.rows.map((r) => ({
              id: r.id,
              date: typeof r.data[date] === "string" ? (r.data[date] as string) : null,
              time: time && typeof r.data[time] === "string" ? (r.data[time] as string) : null,
              done: !!done && r.data[done] === true,
              title: fillWords(rule.subject, { item: { ...r.data, id: r.id, list: c.label } }),
              tick: { recordId: r.id, field: done ?? "", collectionId: c.id },
            })),
          ),
        ),
      );
      return pages.flat().filter((r) => r.tick.field);
    },
  });
  return useMemo(() => {
    if (!app || !lines) return undefined;
    if (near.length) {
      return {
        day: near[0].kind === "today" ? today : addDays(today, 1),
        todos: near.map((l) => ({
          id: l.recordId as string,
          title: l.subject,
          tick: { recordId: l.recordId as string, field: l.doneField as string },
        })),
      };
    }
    if (!later) return null;
    if (!reads.data) return reads.isError ? null : undefined;
    const found = nearestDay(reads.data, today);
    return found
      ? { day: found.day, todos: found.rows.map((r) => ({ id: r.id, title: r.title, tick: r.tick })) }
      : null;
  }, [app, lines, near, later, reads.data, reads.isError, today]);
}
