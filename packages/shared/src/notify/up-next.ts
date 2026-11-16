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
 */
import { formatValue } from "../blocks/bind";
import { WEEKDAYS } from "../format";
import { DUE_WHEN_WORDS } from "../logs/notification";
import type { TodayValues } from "../money/values";
import { addDays, type Ymd } from "../money/ymd";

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
export type UpNextMoney = { appSlug: string; appName: string; now: TodayValues };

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
  /** The entry and its yes or no that, ticked, takes it off: the card's "Done". Null when there's nothing to tick. */
  tick: UpNextTick | null;
};

/** At this share of today's limit, spending is close to it. */
export const NEAR_LIMIT = 0.75;
/** Over by more than this, in sen, it's over; less is "hit": a few sen past doesn't read as over. */
const OVER_BY = 50;

const rmShort = (sen: number) => formatValue(sen / 100, "rmShort");
const rmWhole = (sen: number) => formatValue(sen / 100, "rm");

/** What a money app adds to Up next today: its day against today's limit, and its pay month against the plan. */
export function moneyItems({ appSlug, appName, now }: UpNextMoney): UpNextItem[] {
  const item = (key: string, title: string, badge: string, late = false): UpNextItem => ({
    key: `${appSlug}:${key}`,
    appSlug,
    appName,
    title,
    badge,
    late,
    tick: null,
  });
  const out: UpNextItem[] = [];
  const spent = now.spentToday;
  if (spent > 0 && spent >= now.limit) {
    out.push(
      spent - now.limit > OVER_BY
        ? item("limit", "You're over today's limit", `${rmShort(spent - now.limit)} over today`, true)
        : item("limit", "You've hit today's limit", `${rmShort(0)} left today`, true),
    );
  } else if (spent > 0 && spent >= now.limit * NEAR_LIMIT) {
    out.push(item("near", "Close to today's limit", `${rmShort(now.limit - spent)} left today`));
  }
  // Today's limit under the plan's rate, in whole ringgit as she reads them: the pay month is running over plan.
  if (!now.onTrack) {
    out.push(item("plan", `${rmWhole(now.overPlan)} over plan so far`, `Now ${rmShort(Math.max(0, now.limit))} a day`));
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

/** A line as an Up next item. */
function lineItem(line: UpNextLine): UpNextItem {
  return {
    key: line.recordId ? `${line.appSlug}:${line.recordId}` : line.id,
    appSlug: line.appSlug,
    appName: line.appName,
    title: line.subject,
    badge: lineBadge(line),
    late: line.late,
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
