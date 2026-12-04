// What Home's apps page reads (the Templates board's wFeed, appsGrid), from what the phone already has:
//
//  - Home's messages (useUpNext): Home's lines from GET /api/home/now (the templates' notification rules) with each money
//    app's figures for today, worked out by the shared engine from its facts (GET /api/apps/:slug/money), put in their
//    order and words by the shared `upNextItems`, less what Later or Done hides and the apps "Show items from" leaves out
//    (store/up-next.ts). They wait for every money app's facts on their way, so the count never changes under her as
//    they land. A hidden item comes back on its own once its time is up.
//  - Ticking a to-do from Notifications (useTickDue): the app's one tick path (useUpdateRecord with intent "tick", the
//    to-do's done flag as records/mark-done.ts writes it), its line off Home at once, the undo ring to take it back.
//  - To-do's poster (useWeekLeft): how many to-dos are still to do this week, each list read for its open to-dos.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { today as todayValues } from "@storelah/shared/money/values";
import { addDays } from "@storelah/shared/money/ymd";
import { notifyOf } from "@storelah/shared/notify/rules";
import {
  nextReturn,
  shownItems,
  upNextItems,
  type UpNextItem,
  type UpNextMoney,
  type UpNextTick,
} from "@storelah/shared/notify/up-next";
import { donePatch, flagItem, flagRule, undonePatch } from "@storelah/shared/records/mark-done";

import { useFlowToast } from "@/features/numbers/FlowToast";
import { useUndo } from "@/features/shell/UndoRing";
import { failureText } from "@/lib/api/client";
import { useApps } from "@/lib/api/queries/apps";
import { farRows, markNearest, useHomeNow, type ListRule } from "@/lib/api/queries/home";
import { qk } from "@/lib/api/queries/keys";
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

/** Home's reminders, in order and in their words; null until Home's lines, and each money app's facts on their way, are read. */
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
        return f ? [{ appSlug: app.slug, appName: app.name, now: todayValues(f), currency: f.state.currency }] : [];
      }),
    [engines, facts],
  );
  const hidden = useUpNextHidden((s) => s.hidden);
  const off = useUpNextHidden((s) => s.off);
  const clock = useReturnClock(hidden);
  const lines = home.data?.entries;
  return useMemo(
    () =>
      lines && !waiting ? shownItems(upNextItems(lines, money), hidden, clock).filter((x) => !off[x.appSlug]) : null,
    [lines, waiting, money, hidden, off, clock],
  );
}

/** A to-do to tick: its entry, the table it's in, and its yes or no. */
export type Tickable = UpNextTick;

/** A tick on its way: settles once its write has, and Undo puts the to-do back. */
export type Ticked = { done: Promise<void>; undo: () => void };

/**
 * Ticks a to-do through the app's one tick path, its done flag as its widgets write it, and offers to take it back
 * on the undo ring in the same step, as the app's own ticks do (TreeCard toggleDone). It leaves Home at once
 * (useUpdateRecord's onMutate, markNearest) and comes back if the server refuses, with the refusal said. `words` is
 * what the ring takes back ("Undo Done"); `undo` is its Undo, for a sheet's own Undo to call too.
 */
export function useTickDue(): (tick: Tickable, words?: string) => Ticked {
  const client = useQueryClient();
  const { mutateAsync } = useUpdateRecord();
  const say = useFlowToast((s) => s.say);
  const offerUndo = useUndo((s) => s.offerUndo);
  const withdraw = useUndo((s) => s.withdraw);
  return useCallback(
    ({ recordId, collectionId, field }: Tickable, words = "Done") => {
      const rule = flagRule({ doneField: field });
      if (!rule) return { done: Promise.resolve(), undo: () => {} };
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
      const undo = () => void done.then(() => write(false)).catch(refused);
      // A tick refused has nothing to take back: its ring goes as it says why.
      const done = write(true).catch((e: unknown) => {
        withdraw(undo);
        refused(e);
      });
      offerUndo(words, undo);
      return { done, undo };
    },
    [client, mutateAsync, say, offerUndo, withdraw],
  );
}

/**
 * The rule that reads the app's lists (its first `due` rule over tables), for the fields a to-do has. One rule for
 * Home's To-do count (useWeekLeft) and Notifications' Coming up, so the two read the same lists.
 */
export const listRule = (app: App): ListRule | null => {
  const rule = notifyOf(app.config)?.rules.find((r) => r.kind === "due" && "tables" in r.from);
  return rule && rule.kind === "due" && "tables" in rule.from ? (rule as ListRule) : null;
};

/** Whether an app keeps lists of to-dos: its rules read tables for what's due (To-do's, and any template's like it). */
export const listsTodos = (app: App): boolean => listRule(app) !== null;

/** The Monday of the week `day` is in. */
export const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

/**
 * To-do's card (`poc.html` appsGrid's weekLeft): how many to-dos are still to do this week, Monday to Sunday, the ones
 * from earlier this week included. Each of its lists is read for its open to-dos soonest first, as far as next Monday,
 * under Home's lines' key so a change reads them again and a tick marks them at once (markNearest). Undefined while
 * it's read.
 */
export function useWeekLeft(app: App | undefined, today: string): number | undefined {
  const rule = useMemo(() => (app ? listRule(app) : null), [app]);
  const done = rule?.from.done;
  const tables = useMemo(
    () => (app && rule ? app.collections.filter((c) => rule.from.tables.includes(c.key)) : []),
    [app, rule],
  );
  const monday = today ? mondayOf(today) : "";
  const next = monday ? addDays(monday, 7) : "";
  const ticking = usePendingTicks();
  const reads = useQuery({
    queryKey: [...qk.homeNearestAll, "week", app?.slug ?? "", monday],
    enabled: !!app && !!rule && !!done && tables.length > 0 && !!monday,
    queryFn: async () =>
      rule && done ? (await Promise.all(tables.map((c) => farRows(c, rule, done, next)))).flat() : [],
  });
  return useMemo(() => {
    if (!app || !monday) return undefined;
    if (!rule || !done || tables.length === 0) return 0;
    if (!reads.data) return reads.isError ? 0 : undefined;
    return reads.data.filter((r) => {
      const day = r.date?.slice(0, 10);
      return !r.done && !ticking.includes(r.id) && !!day && day >= monday && day < next;
    }).length;
  }, [app, monday, next, rule, done, tables.length, reads.data, reads.isError, ticking]);
}
