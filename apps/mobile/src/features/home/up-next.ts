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
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { today as todayValues } from "@storelah/shared/money/values";
import { addDays } from "@storelah/shared/money/ymd";
import { notifyOf } from "@storelah/shared/notify/rules";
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
import { failureText } from "@/lib/api/client";
import { useApps } from "@/lib/api/queries/apps";
import { markNearest, useHomeNow, useNearestTodos, type HomeNowResponse, type ListRule } from "@/lib/api/queries/home";
import { useMoneyFactsOf } from "@/lib/api/queries/money";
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
  const slugs = useMemo(() => engines.map((a) => a.slug), [engines]);
  const { facts, waiting } = useMoneyFactsOf(slugs);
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

/**
 * Ticks a to-do through the app's one tick path, its done flag as its widgets write it, and says "Done" with Undo in
 * the same step, as the app's own ticks do (TreeCard toggleDone). It leaves Home at once (useUpdateRecord's onMutate,
 * markNearest) and comes back if the server refuses, with the refusal said. Resolves once the write has settled.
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
        const putBack = markNearest(client, recordId, done);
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
const listRule = (app: App): ListRule | null => {
  const rule = notifyOf(app.config)?.rules.find((r) => r.kind === "due" && "tables" in r.from);
  return rule && rule.kind === "due" && "tables" in rule.from ? (rule as ListRule) : null;
};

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
  const reads = useNearestTodos(app?.slug ?? "", today, rule && done ? { tables, rule, done } : null, later);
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
