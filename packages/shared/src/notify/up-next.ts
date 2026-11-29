/**
 * Home's Up next (`poc.html` v70 dfItems): what most needs doing now across the apps, one card at a time. Pure, so the
 * phone and the tests run the same code. It reads two things the phone already has:
 *
 *  - Home's lines (GET /api/home/now, ./evaluate.ts): what the templates' notification rules hold now, in Home's order.
 *  - Each money app's figures for today (the money engine's `today`, ../money/values.ts), worked out from its facts.
 *
 * The order: overdue first; then each money app's day (today's spending at or past its limit, or three quarters of the
 * way) and its pay month running over plan; then what's due today, each something to tick, and the rest of today's
 * lines, such as a commitment leaving today; tomorrow's only once today holds none of them (To-do's own rules hold its
 * tomorrow back for its today, `unless`; a commitment leaving today holds it back here). A threshold's line is left
 * out: the money app's own figures say it in Up next's words.
 *
 * Each item has a `key` that stays the same from read to read, which a reminder hides it by (`hiddenUntil`).
 *
 * Round 44 (board v59, R44-SPEC §1) reads the same items as Home's messages: a tile ("6 new messages") that opens a
 * sheet grouped by app (`groupByApp`), each row its title over its `meta` (the status and time, never the app's name,
 * which is the group's title). Done (`doneAction`) clears a row with Undo, and for a to-do ticks it off in To-do as
 * well; Later is the reminder above. Home's figures (`upNextCounts`) are counted from the data, not from what shows, so
 * a Later or a cleared alert never changes them.
 *
 * Round 46 (board v63) draws the sheet as one flat list, by app then by urgency (`inAppOrder`), each row one line
 * (`row`): a short title on the left and the when or how much on the right ("Over plan so far … RM 108", "Call Mum …
 * Due today, 8 pm").
 */
import { localDayOf } from "../clock";
import { WEEKDAYS } from "../format";
import { DUE_WHEN_WORDS } from "../logs/notification";
import { AMOUNT_PATTERN, senText } from "../money/currency";
import type { TodayValues } from "../money/values";
import { leadDayTime } from "../day-first";
import { addDays, dayWord, type Ymd } from "../money/ymd";

/** One of Home's lines, as GET /api/home/now sends it (`DueNowEntry`). */
export type UpNextLine = {
  id: string;
  appSlug: string;
  appName: string;
  /** The rule's `when` ("overdue", "today", "tomorrow"), or "crossed" for a threshold. */
  kind: string;
  when: string;
  late: boolean;
  subject: string;
  detail: string;
  recordId: string | null;
  /** The table the row is in. */
  collectionId: string | null;
  doneField: string | null;
};

/** What ticks an item off: its entry, the table it's in, and its yes or no. */
export type UpNextTick = { recordId: string; collectionId: string; field: string };

/** A money app and its figures for today, in sen, as the engine gives them. */
/** A money app's figures for today, and its currency (its engine state's; ringgit when left out). */
export type UpNextMoney = { appSlug: string; appName: string; now: TodayValues; currency?: string | null };

export type UpNextItem = {
  /** The same from read to read: what a reminder hides it by. */
  key: string;
  appSlug: string;
  appName: string;
  /** The card's big line, two lines at most. */
  title: string;
  /** When, or how much: the small grey badge under the title. */
  badge: string;
  /** Overdue, or past today's limit: the badge's words in red. */
  late: boolean;
  /**
   * The row's small line inside its app's group, without the app's name (R44 §1): "Overdue since 13 Nov", "Due today,
   * 8 pm", "Due today", "Tomorrow, 8 pm", "Leaves today", "By RM 12", "Plan"; "" when the title says it all.
   */
  meta: string;
  /**
   * The row as the messages sheet draws it, one line (round 46): a short title on the left, the when or how much on the
   * right ("Over plan so far" … "RM 108"; "Call Mum" … "Due today, 8 pm"; "Netflix leaves today" … "RM 55").
   */
  row: UpNextRow;
  /** The entry and its yes or no that, ticked, takes it off: the card's "Done". Null when there's nothing to tick. */
  tick: UpNextTick | null;
};

/** A row of the messages sheet: its title, and what stands at its right end ("" for nothing). */
export type UpNextRow = { title: string; right: string };

/** At this share of today's limit, spending is close to it. */
export const NEAR_LIMIT = 0.75;
/** Over by more than this, in sen, it's over; less is "hit": a few sen past doesn't read as over. */
const OVER_BY = 50;

/** What a money app adds to Up next today: its day against today's limit, and its pay month against the plan. */
export function moneyItems({ appSlug, appName, now, currency }: UpNextMoney): UpNextItem[] {
  const rmShort = (sen: number) => senText(sen, { currency, style: "short" });
  const rmWhole = (sen: number) => senText(sen, { currency, style: "whole" });
  const item = (key: string, title: string, badge: string, row: UpNextRow, late = false, meta = ""): UpNextItem => ({
    key: `${appSlug}:${key}`,
    appSlug,
    appName,
    title,
    badge,
    late,
    meta,
    row,
    tick: null,
  });
  const out: UpNextItem[] = [];
  const spent = now.spentToday;
  if (spent > 0 && spent >= now.limit) {
    out.push(
      spent - now.limit > OVER_BY
        ? item(
            "limit",
            "You're over today's limit",
            `${rmShort(spent - now.limit)} over today`,
            { title: "Over today's limit", right: rmShort(spent - now.limit) },
            true,
            `By ${rmShort(spent - now.limit)}`,
          )
        : item(
            "limit",
            "You've hit today's limit",
            `${rmShort(0)} left today`,
            { title: "Today's limit reached", right: "Today" },
            true,
          ),
    );
  } else if (spent > 0 && spent >= now.limit * NEAR_LIMIT) {
    const left = `${rmShort(now.limit - spent)} left`;
    out.push(item("near", "Close to today's limit", `${left} today`, { title: "Close to today's limit", right: left }));
  }
  // Today's limit under the plan's rate, in whole ringgit as she reads them: the pay month is running over plan.
  if (!now.onTrack) {
    out.push(
      item(
        "plan",
        `${rmWhole(now.overPlan)} over plan so far`,
        `Now ${rmShort(Math.max(0, now.limit))} a day`,
        { title: "Over plan so far", right: rmWhole(now.overPlan) },
        false,
        "Plan",
      ),
    );
  }
  return out;
}

/** A line's badge in Up next's words: "Overdue since 13 Nov", "Today, 8 pm", "Due today", "Due tomorrow". */
export function lineBadge(line: Pick<UpNextLine, "kind" | "when" | "detail" | "doneField">): string {
  if (line.kind === "overdue") return `Overdue since ${line.when}`;
  // Not something to tick (a commitment leaving today): its own detail says it.
  if (!line.doneField) return line.detail || line.when;
  if (line.kind === "today") return line.when === DUE_WHEN_WORDS.today ? "Due today" : `Today, ${line.when}`;
  if (line.kind === "tomorrow") return line.when === DUE_WHEN_WORDS.tomorrow ? "Due tomorrow" : line.when;
  return line.when;
}

/**
 * A line's meta in the messages sheet's words (board v59 items): "Overdue since 13 Nov", "Due today, 8 pm", "Due today",
 * "Tomorrow, 8 pm", "Due tomorrow"; a commitment leaving today its own detail ("Leaves today"). Never the app's name.
 */
export function lineMeta(line: Pick<UpNextLine, "kind" | "when" | "detail" | "doneField">): string {
  if (line.kind === "overdue") return `Overdue since ${line.when}`;
  if (!line.doneField) return line.detail || line.when;
  if (line.kind === "today") return line.when === DUE_WHEN_WORDS.today ? "Due today" : `Due today, ${line.when}`;
  if (line.kind === "tomorrow") return line.when === DUE_WHEN_WORDS.tomorrow ? "Due tomorrow" : line.when;
  return line.when;
}

/** A time as the sheet writes it, with the founder's colon: "3.30 pm" reads "3:30 pm". */
const colonTime = (words: string) => words.replace(/(\d)\.(\d\d) (am|pm)/g, "$1:$2 $3");
/** A day of the month as the sheet writes it: "13 Nov" reads "13th Nov". */
const ordinalDay = (words: string) => words.replace(/^(\d{1,2}) /, (_, d: string) => `${dayWord(Number(d))} `);
const lowerFirst = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);
/** A subject that ends in its amount ("Netflix RM 55"): the name, then the amount. */
const AMOUNT_LAST = new RegExp(`^(.*\\S) (${AMOUNT_PATTERN})$`);

/**
 * A line as the messages sheet's row (board v63): a to-do's title with "Overdue, 13th Nov", "Due today, 8 pm", "Due
 * today", "Due tomorrow, 8 pm" or "Due tomorrow" on the right. Anything with nothing to tick whose subject ends in its
 * amount (a commitment leaving today, "Netflix RM 55" with "Leaves today") reads "Netflix leaves today" with "RM 55" on
 * the right; any other keeps its subject, with its detail on the right.
 */
export function lineRow(line: Pick<UpNextLine, "kind" | "when" | "subject" | "detail" | "doneField">): UpNextRow {
  const title = line.subject;
  if (line.kind === "overdue") return { title, right: `Overdue, ${ordinalDay(line.when)}` };
  if (!line.doneField) {
    const m = AMOUNT_LAST.exec(line.subject);
    if (m && line.detail) return { title: `${m[1]} ${lowerFirst(line.detail)}`, right: m[2] };
    return { title, right: line.detail || line.when };
  }
  const when = colonTime(line.when);
  // The day first, then the time, as Home says every moment (../day-first.ts).
  if (line.kind === "today")
    return { title, right: leadDayTime("Due", "today", when === DUE_WHEN_WORDS.today ? "" : when) };
  if (line.kind === "tomorrow") {
    const at = when === DUE_WHEN_WORDS.tomorrow ? "" : when.replace(`${DUE_WHEN_WORDS.tomorrow}, `, "");
    return { title, right: leadDayTime("Due", "tomorrow", at) };
  }
  return { title, right: when };
}

/** A line as an Up next item. */
function lineItem(line: UpNextLine): UpNextItem {
  return {
    key: line.recordId ? `${line.appSlug}:${line.recordId}` : line.id,
    appSlug: line.appSlug,
    appName: line.appName,
    title: line.subject,
    badge: lineBadge(line),
    late: line.late,
    meta: lineMeta(line),
    row: lineRow(line),
    tick: tickOf(line),
  };
}

/** What ticks a line off, when it has a row in a table and a yes or no. */
export function tickOf(line: Pick<UpNextLine, "recordId" | "collectionId" | "doneField">): UpNextTick | null {
  const { recordId, collectionId, doneField } = line;
  return recordId && collectionId && doneField ? { recordId, collectionId, field: doneField } : null;
}

/** Up next, in its order (the top of this file), every item once. */
export function upNextItems(lines: readonly UpNextLine[], money: readonly UpNextMoney[] = []): UpNextItem[] {
  const shown = lines.filter((l) => l.kind !== "crossed");
  const overdue = shown.filter((l) => l.late);
  const today = shown.some((l) => !l.late && l.kind === "today");
  const rest = shown.filter((l) => !l.late && !(today && l.kind === "tomorrow"));
  const items = [
    ...overdue.map(lineItem),
    ...money.flatMap(moneyItems),
    ...rest.filter((l) => l.doneField).map(lineItem),
    ...rest.filter((l) => !l.doneField).map(lineItem),
  ];
  const seen = new Set<string>();
  return items.filter((x) => (seen.has(x.key) ? false : (seen.add(x.key), true)));
}

// ---- Home's messages (round 44): grouped by app, Done, and the figures -------------------------------------------------

/** One app's rows in the messages sheet: the group's title is the app's name, its rows in Up next's order. */
export type UpNextGroup = { appSlug: string; appName: string; items: UpNextItem[] };

/** The items grouped by app, each group where its app's first item stands (the most urgent app first). */
export function groupByApp(items: readonly UpNextItem[]): UpNextGroup[] {
  const groups = new Map<string, UpNextGroup>();
  for (const x of items) {
    const g = groups.get(x.appSlug);
    if (g) g.items.push(x);
    else groups.set(x.appSlug, { appSlug: x.appSlug, appName: x.appName, items: [x] });
  }
  return [...groups.values()];
}

/**
 * The items as the messages sheet lists them (round 46): one flat list, by app in `slugs`' order (the person's apps; one
 * not among them last), each app's in Up next's own order, most urgent first.
 */
export function inAppOrder(items: readonly UpNextItem[], slugs: readonly string[]): UpNextItem[] {
  const at = (slug: string) => {
    const i = slugs.indexOf(slug);
    return i < 0 ? slugs.length : i;
  };
  return items
    .map((x, i) => ({ x, i }))
    .sort((a, b) => at(a.x.appSlug) - at(b.x.appSlug) || a.i - b.i)
    .map(({ x }) => x);
}

/** Home's reminders line (round 64): "6 new reminders", "1 new reminder", between "You have" and "today". */
export function remindersWords(count: number): string {
  return `${count} new ${count === 1 ? "reminder" : "reminders"}`;
}

/** What Home's reminders line says with none left (round 64), in the quieter grey. */
export const REMINDERS_NONE = "All caught up";

/**
 * The Messages sheet's old tile (founder, 24 Nov): "6 new messages", "1 new message", "All caught up" at none. Home says
 * `remindersWords` now; this goes once the sheet moves to Notifications.
 */
export function messagesTitle(count: number): string {
  if (count <= 0) return "All caught up";
  return `${count} new ${count === 1 ? "message" : "messages"}`;
}

/** The sheet's done state, once its last row has cleared (V1's, under the bell). */
export const ALL_CAUGHT_UP = "You're all caught up.";

/**
 * What Done does to a row (founder, 24 Nov): a to-do is ticked off in its app (`tick`, the app's one tick path) as well
 * as cleared from the sheet; an alert (Expenses') is only cleared. Either way the toast offers Undo.
 */
export type UpNextDone = { key: string; tick: UpNextTick | null };

export function doneAction(item: Pick<UpNextItem, "key" | "tick">): UpNextDone {
  return { key: item.key, tick: item.tick };
}

/** The items not yet cleared by Done; `cleared` holds their keys (Undo takes a key back out). */
export function unclearedItems(
  items: readonly UpNextItem[],
  cleared: ReadonlySet<string> | readonly string[],
): UpNextItem[] {
  const gone = cleared instanceof Set ? cleared : new Set(cleared as readonly string[]);
  return items.filter((x) => !gone.has(x.key));
}

/** Home's three figures (board v59's tiles: Overdue to-dos, To-dos due today, Done today). */
export type UpNextCounts = { overdue: number; dueToday: number; doneToday: number };

/** A to-do as the figures read it: its day, whether it's done, and when it was ticked. */
export type CountRow = { date: Ymd | string | null; done: boolean; doneAt?: string | null };

/**
 * Home's figures, counted from the data, never from what the sheet shows: a Later, a reminder or a cleared alert hides
 * a row but leaves its count. Overdue: to-dos still to do from before today. Due today: to-dos still to do today, and
 * the commitments leaving today. Done today: to-dos ticked today (their `doneAt` in the app's zone).
 */
export function upNextCounts({
  todos,
  commitmentsToday = 0,
  today,
}: {
  todos: readonly CountRow[];
  commitmentsToday?: number;
  today: Ymd;
}): UpNextCounts {
  let overdue = 0;
  let dueToday = commitmentsToday;
  let doneToday = 0;
  for (const t of todos) {
    const day = t.date ? t.date.slice(0, 10) : null;
    if (t.done) {
      if (t.doneAt && localDayOf(t.doneAt) === today) doneToday++;
    } else if (day && day < today) overdue++;
    else if (day === today) dueToday++;
  }
  return { overdue, dueToday, doneToday };
}

/**
 * The same figures from Home's lines alone (GET /api/home/now), before any reminder or Done hides one: overdue to-dos
 * (late lines with a yes or no), what's due today (today's to-dos and the commitments leaving today), and `doneToday`
 * as the caller counted it (the lines hold only what's still to do).
 */
export function lineCounts(lines: readonly UpNextLine[], doneToday = 0): UpNextCounts {
  const shown = lines.filter((l) => l.kind !== "crossed");
  const keyOf = (l: UpNextLine) => (l.recordId ? `${l.appSlug}:${l.recordId}` : l.id);
  const once = (ls: UpNextLine[]) => new Set(ls.map(keyOf)).size;
  return {
    overdue: once(shown.filter((l) => l.late && l.doneField)),
    dueToday: once(shown.filter((l) => !l.late && l.kind === "today")),
    doneToday,
  };
}

/** A reminder's hidden items: each key until when (ms since the epoch). */
export type HiddenUntil = Readonly<Record<string, number>>;

/** The items a reminder isn't hiding at `nowMs`. */
export function shownItems(items: readonly UpNextItem[], hidden: HiddenUntil, nowMs: number): UpNextItem[] {
  return items.filter((x) => !((hidden[x.key] ?? 0) > nowMs));
}

/** The reminders still running at `nowMs`; the rest are dropped. */
export function liveHidden(hidden: HiddenUntil, nowMs: number): Record<string, number> {
  return Object.fromEntries(Object.entries(hidden).filter(([, until]) => until > nowMs));
}

/** The soonest a hidden item comes back, or null when none is hidden. */
export function nextReturn(hidden: HiddenUntil, nowMs: number): number | null {
  const ahead = Object.values(hidden).filter((until) => until > nowMs);
  return ahead.length ? Math.min(...ahead) : null;
}

/** "Remind me"'s choices, in minutes, as its menu says them. */
export const REMIND_CHOICES = [
  { label: "10 minutes", minutes: 10 },
  { label: "30 minutes", minutes: 30 },
  { label: "1 hour", minutes: 60 },
] as const;

/** What the toast says once an item is hidden: "Reminder in 30 minutes". */
export const remindWords = (label: string) => `Reminder in ${label}`;

// ---- To-do's card: the nearest day's to-dos -----------------------------------------------------------------------------

/** A to-do as a list's rows give it. */
export type DayRow = { id: string; date: Ymd | null; time: string | null; done: boolean };

/** "today", "tomorrow", or "Tue 17": how To-do's card says the day its figure counts. */
export function dayWords(day: Ymd, today: Ymd): string {
  if (day === today) return "today";
  if (day === addDays(today, 1)) return "tomorrow";
  const date = new Date(`${day}T00:00:00Z`);
  return `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()}`;
}

/**
 * The nearest day from today on that has a to-do still to do, and its to-dos, timed ones first, soonest first: To-do's
 * card counts them and ticks the first. Never an overdue one. Null when nothing is ahead.
 */
export function nearestDay<T extends DayRow>(rows: readonly T[], today: Ymd): { day: Ymd; rows: T[] } | null {
  const ahead = rows.filter((r) => !r.done && r.date !== null && r.date.slice(0, 10) >= today);
  if (!ahead.length) return null;
  const day = ahead.map((r) => (r.date as string).slice(0, 10)).sort()[0];
  const onDay = ahead
    .filter((r) => (r.date as string).slice(0, 10) === day)
    .sort((a, b) => (a.time && b.time ? a.time.localeCompare(b.time) : a.time ? -1 : b.time ? 1 : 0));
  return { day, rows: onDay };
}
