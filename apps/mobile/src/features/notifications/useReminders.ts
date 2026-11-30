// What Notifications reads (the Templates board's v88 nToday and nItems), from what the phone already has:
//
//  - Today: Home's reminders (features/home/up-next.ts useUpNext), the same hook, order and hiding, so the tab always
//    holds as many as Home's line says. A to-do among them takes its row's date, time and note from its list's open
//    to-dos, read once below; anything else stands under today.
//  - Coming up: the same read's open to-dos dated after today up to two weeks on, and each money app's commitments leaving
//    in those days (the engine's own commitmentEvents over its facts).
//
// The open to-dos are read under Home's lines' key (qk.homeNearestAll), so a change reads them again and a tick marks
// them done at once (markNearest), as Home's To-do poster does; a to-do being ticked is left out meanwhile.
//
// With no apps at all (Home's own `none`), Home's lines are never read: both lists stand empty at once, under the
// phone's own today as Pick a day counts it, so the tab says No reminders yet today instead of loading for ever.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { dayKey } from "@storelah/shared/logs/days";
import { addDays } from "@storelah/shared/money/ymd";
import {
  COMING_UP_DAYS,
  reminderDays,
  todayCards,
  upCards,
  type ReminderCard,
  type TimelineRow,
} from "@storelah/shared/notify/timeline";

import { listRule, runsEngine, useUpNext } from "@/features/home/up-next";
import { useApps } from "@/lib/api/queries/apps";
import { farRows, useHomeNow } from "@/lib/api/queries/home";
import { qk } from "@/lib/api/queries/keys";
import { useMoneyFactsOf } from "@/lib/api/queries/money";
import { usePendingTicks } from "@/lib/api/queries/records";

type App = ResponseOf<"apps">["apps"][number];
const NO_APPS: App[] = [];
const NO_CARDS: ReminderCard[] = [];

export type Reminders = {
  /** The day the server counts as today; "" until Home's lines are read (the phone's today with no apps). */
  day: string;
  /** Today's cards, in Home's order; null while they're read. */
  today: ReminderCard[] | null;
  /** Coming up's cards; null while they're read. */
  up: ReminderCard[] | null;
  /** The days Pick a day marks with a dot. */
  days: string[];
  /** Home's lines, or the lists' to-dos, did not load. */
  failed: boolean;
  /** Reads Home's lines, the lists and the money facts again; settles once they're back. */
  retry: () => Promise<void>;
};

export function useReminders(): Reminders {
  const client = useQueryClient();
  const appsRead = useApps();
  const apps = appsRead.data?.apps ?? NO_APPS;
  // The apps are read and there are none: nothing to remind of, and nothing more to wait for.
  const none = !!appsRead.data && apps.length === 0;
  const home = useHomeNow({ enabled: apps.length > 0 });
  const items = useUpNext();
  const today = home.data?.day ?? (none ? dayKey(new Date()) : "");
  const until = today ? addDays(today, COMING_UP_DAYS + 1) : "";

  // Every list of every app that keeps lists of to-dos, with its rule.
  const lists = useMemo(
    () =>
      apps.flatMap((app) => {
        const rule = listRule(app);
        const done = rule?.from.done;
        if (!rule || !done) return [];
        return app.collections.filter((c) => rule.from.tables.includes(c.key)).map((c) => ({ app, c, rule, done }));
      }),
    [apps],
  );
  const ticking = usePendingTicks();
  const rows = useQuery({
    queryKey: [...qk.homeNearestAll, "notifications", lists.map((l) => l.c.id).join(","), until],
    enabled: lists.length > 0 && !!until,
    queryFn: async () =>
      (
        await Promise.all(
          lists.map(async ({ app, c, rule, done }) =>
            (await farRows(c, rule, done, until)).map((r) => ({ ...r, appSlug: app.slug, appName: app.name })),
          ),
        )
      ).flat(),
  });
  const open = useMemo(() => (rows.data ?? []).filter((r) => !r.done && !ticking.includes(r.id)), [rows.data, ticking]);
  const rowsRead = lists.length === 0 || !!rows.data || rows.isError;

  const engines = useMemo(() => apps.filter(runsEngine), [apps]);
  const { facts, waiting } = useMoneyFactsOf(useMemo(() => engines.map((a) => a.slug), [engines]));
  const meta = useMemo(() => apps.map((a) => ({ slug: a.slug, name: a.name, templateSlug: a.templateSlug })), [apps]);

  const todayList = useMemo(
    () => (none ? NO_CARDS : items && today && rowsRead ? todayCards(items, open as TimelineRow[], today, meta) : null),
    [none, items, today, rowsRead, open, meta],
  );
  const up = useMemo(() => {
    if (none) return NO_CARDS;
    if (!today || !rowsRead || waiting) return null;
    const todos = apps.map((a) => ({
      appSlug: a.slug,
      appName: a.name,
      rows: open.filter((r) => r.appSlug === a.slug) as TimelineRow[],
    }));
    const money = engines.flatMap((a, i) => {
      const f = facts[i];
      return f ? [{ appSlug: a.slug, appName: a.name, commitments: f.commitments, currency: f.state.currency }] : [];
    });
    return upCards(todos, money, today, meta);
  }, [none, today, rowsRead, waiting, apps, open, engines, facts, meta]);
  const days = useMemo(() => reminderDays(todayList ?? [], up ?? [], today), [todayList, up, today]);

  return {
    day: today,
    today: todayList,
    up,
    days,
    failed: (appsRead.isError && !appsRead.data) || (home.isError && !home.data) || (rows.isError && !rows.data),
    retry: async () => {
      await Promise.all([
        appsRead.isError ? appsRead.refetch() : null,
        home.refetch(),
        lists.length ? rows.refetch() : null,
        ...engines.map((a) => client.refetchQueries({ queryKey: qk.money(a.slug) })),
      ]);
    },
  };
}
