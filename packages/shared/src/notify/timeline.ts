/**
 * Notifications as reminders (the Templates board's v88 `notifications()`, rounds 54 to 63 and 65 to 67): two tabs of
 * cards on one timeline, each card under its date's node. Pure, so the phone and the tests run the same code.
 *
 *  - Today is Home's reminders (./up-next.ts `upNextItems`, less what Done hid) item for item, so its count is
 *    always Home's line's. A to-do found among its list's open rows takes that row's own date, time and note: an
 *    overdue one stands under its own date, before today's (and tomorrow's, which Home shows when today holds none,
 *    after it). Anything else (a money app's figures, a commitment leaving
 *    today, another template's line) stands under today.
 *  - Coming up is every open to-do dated after today up to two weeks on, and each money app's commitments leaving in
 *    those days.
 *
 * The founder's rules: reminders only; one node per date, never per card; a card never repeats a day its date already
 * says, and the list never says "Today"; a status is coloured words, never a coloured fill.
 */
import { formatValue } from "../blocks/bind";
import { colonClock } from "../day-first";
import { MONTHS, WEEKDAYS } from "../format";
import { commitmentEvents, type CommitmentRow } from "../money/values";
import { addDays, type Ymd } from "../money/ymd";
import { notePlain } from "../notes/rich";
import { notifyOf } from "./rules";
import type { UpNextItem, UpNextTick } from "./up-next";

export type ReminderKind = "todo" | "money" | "commitment";
export type ReminderTab = "today" | "up";

/** One card of the timeline. */
export type ReminderCard = {
  /** The same from read to read; a Today card's is its Up next item's, which Done hides it by. */
  key: string;
  appSlug: string;
  appName: string;
  /** The template the app was made from: whose colour its badge is. */
  templateSlug: string | null;
  /** The date it stands under. */
  day: Ymd;
  /** "HH:MM", or null when it has no time. */
  time: string | null;
  /** Line 2. */
  title: string;
  /** Line 1's right end: "Overdue", "8 pm", "RM 108"; "" for nothing. */
  right: string;
  /** Overdue, or past today's limit: the right end in the late red. */
  late: boolean;
  /** A money app's figure (over or near today's limit, over plan): after the late ones on Today. */
  status: boolean;
  /** Line 3, the to-do's note; null when it has none. */
  note: string | null;
  /** What Done ticks off; null when there's nothing to tick. */
  tick: UpNextTick | null;
  /** A Coming up commitment's row in its app's facts, for its preview (board `SHEETS["n-commit"]`); else null. */
  commitment: string | null;
  kind: ReminderKind;
};

/** An open to-do as its list's rows give it, with the note its table keeps (null when none). */
export type TimelineRow = {
  id: string;
  date: string | null;
  time: string | null;
  title: string;
  note: string | null;
  tick: UpNextTick;
};

/** An app's name and template, by slug. */
export type TimelineApp = { slug: string; name: string; templateSlug?: string | null };

/** How far Coming up runs: two weeks after today. */
export const COMING_UP_DAYS = 14;

/** What each tab says with nothing on it (board v103 `esBox`, rounds 75b and 77), with nothing to add (round 88). */
export const TIMELINE_EMPTY = {
  today: "No reminders today",
  // Round 93 (board v120): the page's noun, as Today's.
  up: "No reminders coming up",
} as const;

/** The app filter's first choice (board v103 `.n-apps`, rounds 76 and 77): every app's reminders. */
export const TIMELINE_ALL = "all";

/** One choice of the app filter: "All", or an app by its slug and name. */
export type TimelineFilter = { value: string; label: string };

/**
 * The app filter's choices: "All", then each app that sends reminders (its own notification rules, or a money engine
 * whose commitments come up), in the order given (the Shelf's). Read from the apps the person has, never a fixed list.
 */
export function timelineFilters(apps: readonly { slug: string; name: string; config?: unknown }[]): TimelineFilter[] {
  const sends = (config: unknown) => notifyOf(config) !== null || (isRecord(config) && isRecord(config.engine));
  return [
    { value: TIMELINE_ALL, label: "All" },
    ...apps.filter((a) => sends(a.config)).map((a) => ({ value: a.slug, label: a.name })),
  ];
}

/**
 * The cards of the app picked in the filter, or every card for "All" and for an app no longer offered. A view filter
 * only: what Home's line counts doesn't change.
 */
export function byApp(cards: readonly ReminderCard[], app: string, offered: readonly TimelineFilter[]): ReminderCard[] {
  if (app === TIMELINE_ALL || !offered.some((f) => f.value === app)) return [...cards];
  return cards.filter((c) => c.appSlug === app);
}

/** The tabs, in order (no Past: what's still to do from before today is Today's, overdue). */
export const TIMELINE_TABS = [
  { value: "today", label: "Today" },
  { value: "up", label: "Coming up" },
] as const satisfies readonly { value: ReminderTab; label: string }[];

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const dayOf = (date: string | null) => (date ? date.slice(0, 10) : null);
const weekdayOf = (day: Ymd) =>
  new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)))).getUTCDay();

/** A to-do's right end: "Overdue" when late, else its time ("8 pm", "10:30 am"), else nothing. */
export function todoRight({ late, time }: { late: boolean; time: string | null }): string {
  if (late) return "Overdue";
  return time ? colonClock(time) : "";
}

/** An amount in sen as a card writes it, in the app's currency (ringgit when left out): "RM 55", "S$55". */
const rmShort = (sen: number, currency?: string | null) => formatValue(sen / 100, "rmShort", currency);

/**
 * Today's cards: `items` (Home's reminders, in their order) as cards. A to-do whose row is among `rows` takes the row's
 * date, time and note; everything else stands under `today`.
 */
export function todayCards(
  items: readonly UpNextItem[],
  rows: readonly TimelineRow[],
  today: Ymd,
  apps: readonly TimelineApp[] = [],
): ReminderCard[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const templateOf = (slug: string) => apps.find((a) => a.slug === slug)?.templateSlug ?? null;
  return items.map((x): ReminderCard => {
    const base = { key: x.key, appSlug: x.appSlug, appName: x.appName, templateSlug: templateOf(x.appSlug) };
    if (x.money)
      return {
        ...base,
        day: today,
        time: null,
        title: x.row.title,
        right: x.row.right,
        late: x.late,
        status: true,
        note: null,
        tick: null,
        commitment: null,
        kind: "money",
      };
    if (!x.tick)
      return {
        ...base,
        day: today,
        time: null,
        title: x.row.title,
        right: x.row.right,
        late: x.late,
        status: false,
        note: null,
        tick: null,
        commitment: null,
        kind: "commitment",
      };
    const row = byId.get(x.tick.recordId);
    const day = dayOf(row?.date ?? null);
    const time = row?.time ?? null;
    return {
      ...base,
      // A to-do stands under its own date: an overdue one before today's, tomorrow's (Home shows it when today holds
      // none) after it; one with no row read stands under today.
      day: day ?? today,
      time,
      title: x.title,
      right: todoRight({ late: x.late, time }),
      late: x.late,
      status: false,
      // Line 3 is one line: a note's plain words (round 97).
      note: notePlain(row?.note) || null,
      tick: x.tick,
      commitment: null,
      kind: "todo",
    };
  });
}

/** A money app's commitments, as its facts hold them. */
export type TimelineMoney = {
  appSlug: string;
  appName: string;
  commitments: readonly CommitmentRow[];
  /** The app's currency, its engine state's (money/currency.ts); ringgit when left out. */
  currency?: string | null;
};

/**
 * Coming up's cards: each open to-do dated after `today` up to `COMING_UP_DAYS` on (`rows` of `appSlug`), and each money
 * app's commitments leaving in those days.
 */
export function upCards(
  todos: readonly { appSlug: string; appName: string; rows: readonly TimelineRow[] }[],
  money: readonly TimelineMoney[],
  today: Ymd,
  apps: readonly TimelineApp[] = [],
): ReminderCard[] {
  const end = addDays(today, COMING_UP_DAYS);
  const templateOf = (slug: string) => apps.find((a) => a.slug === slug)?.templateSlug ?? null;
  const out: ReminderCard[] = [];
  const seen = new Set<string>();
  for (const { appSlug, appName, rows } of todos)
    for (const r of rows) {
      const day = dayOf(r.date);
      const key = `${appSlug}:${r.id}`;
      if (!day || day <= today || day > end || seen.has(key)) continue;
      seen.add(key);
      out.push({
        key,
        appSlug,
        appName,
        templateSlug: templateOf(appSlug),
        day,
        time: r.time,
        title: r.title,
        right: todoRight({ late: false, time: r.time }),
        late: false,
        status: false,
        note: notePlain(r.note) || null,
        tick: r.tick,
        commitment: null,
        kind: "todo",
      });
    }
  for (const { appSlug, appName, commitments, currency } of money)
    for (const { date, row } of commitmentEvents(commitments, addDays(today, 1), end))
      out.push({
        key: `${appSlug}:commitment:${row.id}:${date}`,
        appSlug,
        appName,
        templateSlug: templateOf(appSlug),
        day: date,
        time: null,
        title: row.what,
        right: row.amount === null ? "" : rmShort(row.amount, currency),
        late: false,
        status: false,
        note: null,
        tick: null,
        commitment: row.id,
        kind: "commitment",
      });
  return out;
}

/** Within a date on Today: late first, then status items, then timed by time, then untimed. */
const todayClass = (c: ReminderCard) => (c.late ? 0 : c.status ? 1 : c.time ? 2 : 3);

/** A date's cards in the tab's order; cards that tie keep the order they came in. */
export function orderCards(cards: readonly ReminderCard[], tab: ReminderTab): ReminderCard[] {
  return cards
    .map((c, i) => ({ c, i }))
    .sort((a, b) => {
      if (tab === "today") {
        const d = todayClass(a.c) - todayClass(b.c);
        if (d) return d;
        if (todayClass(a.c) === 2) return (a.c.time ?? "").localeCompare(b.c.time ?? "") || a.i - b.i;
        return a.i - b.i;
      }
      // Coming up: timed first by time, then untimed.
      const ta = a.c.time ? 0 : 1;
      const tb = b.c.time ? 0 : 1;
      return ta - tb || (a.c.time && b.c.time ? a.c.time.localeCompare(b.c.time) : 0) || a.i - b.i;
    })
    .map(({ c }) => c);
}

/** A date as VoiceOver says it: "Yesterday", "Tomorrow", else "Tue 17 Nov" (today's own date too: never "Today"). */
export function dayLabel(day: Ymd, today: Ymd): string {
  if (day === addDays(today, -1)) return "Yesterday";
  if (day === addDays(today, 1)) return "Tomorrow";
  return `${WEEKDAYS[weekdayOf(day)]} ${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
}

/** A card as VoiceOver reads it: "To-do, Fri 13 Nov, Overdue, Fix the login bug, Crashes on Android 14". */
export function cardLabel(card: ReminderCard, today: Ymd): string {
  return [card.appName, dayLabel(card.day, today), card.right, card.title, card.note].filter(Boolean).join(", ");
}

/** A month row's words: "December", or "January 2027" when it isn't `today`'s year. */
export function monthLabel(day: Ymd, today: Ymd): string {
  const name = MONTH_NAMES[Number(day.slice(5, 7)) - 1];
  return day.slice(0, 4) === today.slice(0, 4) ? name : `${name} ${day.slice(0, 4)}`;
}

export type TimelineMonth = { kind: "month"; key: string; label: string };
export type TimelineDate = {
  kind: "date";
  key: string;
  day: Ymd;
  /** The weekday over the date, in title case (board v110, round 81: no capitals): "Fri". */
  weekday: string;
  /** The day of the month, under its weekday. */
  num: number;
  /** What VoiceOver says for the date (`dayLabel`). */
  label: string;
  /** The day in focus: today on Today, the picked day on Coming up. */
  focus: boolean;
  cards: ReminderCard[];
};
export type TimelineItem = TimelineMonth | TimelineDate;

/**
 * The timeline: one group per date, dates ascending, each date's cards in the tab's order, and a month row where a
 * date's month differs from the date before (for the first date, from today's month). On Coming up a picked later day
 * with nothing on it still gets its group, with no cards, so the jump lands somewhere.
 */
export function timelineGroups(
  cards: readonly ReminderCard[],
  { today, tab, picked = null }: { today: Ymd; tab: ReminderTab; picked?: Ymd | null },
): TimelineItem[] {
  const byDay = new Map<Ymd, ReminderCard[]>();
  for (const c of cards) {
    const list = byDay.get(c.day);
    if (list) list.push(c);
    else byDay.set(c.day, [c]);
  }
  if (tab === "up" && picked && picked > today && !byDay.has(picked)) byDay.set(picked, []);
  const days = [...byDay.keys()].sort();
  const out: TimelineItem[] = [];
  let prev = today;
  for (const day of days) {
    if (day.slice(0, 7) !== prev.slice(0, 7))
      out.push({ kind: "month", key: `month-${day.slice(0, 7)}`, label: monthLabel(day, today) });
    prev = day;
    out.push({
      kind: "date",
      key: `date-${day}`,
      day,
      weekday: WEEKDAYS[weekdayOf(day)],
      num: Number(day.slice(8, 10)),
      label: dayLabel(day, today),
      focus: tab === "today" ? day === today : day === picked,
      cards: orderCards(byDay.get(day) ?? [], tab),
    });
  }
  return out;
}

/**
 * How many reminders each day holds, for Pick a day's heatmap (board round 97, `SHEETS["n-date"]`'s `cnt`): every Today
 * card counted on today (the overdue ones too), and every Coming up card on its own day. A day with none is left out.
 */
export function reminderCounts(
  today: readonly ReminderCard[],
  up: readonly ReminderCard[],
  todayDay: Ymd,
): Record<Ymd, number> {
  const counts: Record<Ymd, number> = {};
  if (today.length) counts[todayDay] = today.length;
  for (const c of up) counts[c.day] = (counts[c.day] ?? 0) + 1;
  return counts;
}

/** The days that hold a reminder (reminderCounts' days), in order. */
export function reminderDays(today: readonly ReminderCard[], up: readonly ReminderCard[], todayDay: Ymd): Ymd[] {
  return Object.keys(reminderCounts(today, up, todayDay)).sort();
}

/** Pick a day's heat step for a day's count: 0 for none, then 1, 2, 3, and 4 for four or more (`nh1` to `nh4`). */
export function heatStep(count: number | undefined): 0 | 1 | 2 | 3 | 4 {
  if (!count || count < 1) return 0;
  return Math.min(4, Math.floor(count)) as 1 | 2 | 3 | 4;
}
