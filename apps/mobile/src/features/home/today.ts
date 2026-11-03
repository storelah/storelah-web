// The pure half of Home (app/(tabs)/apps/index.tsx): which of an app's Overview cards its top sheet shows, which table
// its Today card reads, what that card lists, and the words a capture row shows. No React, so it is tested alone.
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { MONTH_NAMES } from "@storelah/shared/clock";
import { formatValue } from "@storelah/shared/format";
import { dayKey, dayLabel, timeOfDay } from "@storelah/shared/logs/days";
import type { TableRow, UpcomingRow } from "@storelah/shared/records/component-data";
import { doneRule, flagRule, type DoneRule } from "@storelah/shared/records/mark-done";
import type { UpcomingConfig } from "@storelah/shared/registry/components";
import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import type { WidgetData } from "@storelah/shared/widgets/data";
import { dueBand, dueBefore, openItems, openItemsFromRows, rolledDueText } from "@storelah/shared/widgets/derive";
import { pickAmountFieldKey } from "@storelah/shared/registry/fields";
import { dueBadge, type DueTone } from "@storelah/shared/render/due";
import type { CaptureCard } from "@storelah/shared/capture/queue-core";
import { NOTIFICATION_STATUS } from "@storelah/shared/logs/notification";

import { cardStatus, entryName } from "@/features/capture/JobCardStack";
import type { AppBundle } from "@/lib/api/queries/apps";
import { valueText } from "@/renderer/widgets/format";
import { entryLine, itemTitle } from "@/renderer/widgets/lines";

type Comp = AppBundle["components"][number];
type Collection = AppBundle["collections"][number];

/** A figure: the first card the sheet shows. */
const FIGURES = new Set(["summary_card", "goal", "streak"]);
/**
 * A short picture of the same data: the second. Views that grow with the data (a chart, a board, a calendar, a table,
 * a ranking) stay on the app page: the sheet is a glance, not a dashboard.
 */
const DETAILS = new Set(["burndown", "upcoming", "goal", "streak", "summary_card"]);

/** The most figures in a row the sheet shows, and the most cards in all. */
const GLANCE_FIGURES = 3;
const GLANCE_MAX = 4;

/**
 * The Overview cards Home's sheet shows for an app, in the app's order of importance for a glance: its first figure
 * (a summary, a goal, a streak) and the figures straight after it (an Overview that opens on several headline numbers
 * shows up to three of them), then the first card that pictures its data (a budget line, what is due). With one
 * figure and nothing to picture it, the next figure. Four at most; fewer when the app has fewer. A tall glance stops at
 * the sheet's cap and scrolls inside it (features/home/layout.ts).
 */
export function glanceComponents(components: readonly Comp[]): Comp[] {
  // An app made from a template names its own: the cards it puts on Home, by their order (ties keep page order).
  const placed = components.filter((c) => homeOrder(c) != null);
  if (placed.length > 0) return [...placed].sort((a, b) => homeOrder(a)! - homeOrder(b)!);
  const start = components.findIndex((c) => FIGURES.has(c.type));
  const figures: Comp[] = [];
  for (let i = start; i >= 0 && i < components.length && figures.length < GLANCE_FIGURES; i++) {
    if (!FIGURES.has(components[i].type)) break;
    figures.push(components[i]);
  }
  const detail = components.find((c) => DETAILS.has(c.type) && !FIGURES.has(c.type));
  const rest =
    detail || figures.length !== 1 ? undefined : components.find((c) => c !== figures[0] && DETAILS.has(c.type));
  return [...figures, detail ?? rest].filter((c): c is Comp => c != null).slice(0, GLANCE_MAX);
}

/** Where a card's template puts it on Home (`config.home.order`), else null. */
const homeOrder = (c: Comp): number | null => {
  const order = (c.config as { home?: { order?: unknown } } | null)?.home?.order;
  return typeof order === "number" ? order : null;
};

/**
 * `?surface=home` when the data route can answer for Home alone: every card says where it goes (the route sends only
 * those), and the Entries half doesn't read the batch (it has `layout.home.entries`).
 */
export function homeSurface(bundle: Pick<AppBundle, "app">, shown: readonly Comp[]): "home" | undefined {
  return homeEntries(bundle) && shown.length > 0 && shown.every((c) => homeOrder(c) != null) ? "home" : undefined;
}

/** One value a row can show (the first non-empty wins): a field, with words in front of it. */
export type EntryValue = { field: string; prefix?: string };
/** What feeds an app's Entries half (`layout.home.entries`, section 1 of the design). */
export type HomeEntries = { table: string; title: string; value: readonly EntryValue[]; day: string };

/** The app's `layout.home.entries`, frozen at adoption; null for an app with none. */
export function homeEntries(bundle: Pick<AppBundle, "app">): HomeEntries | null {
  const config = bundle.app.config as { layout?: { home?: { entries?: HomeEntries } } } | null | undefined;
  return config?.layout?.home?.entries ?? null;
}

const collectionKey = (c: Comp): string | undefined => {
  const key = (c.config as { collection?: unknown }).collection;
  return typeof key === "string" ? key : undefined;
};

/** The table Home's Today card reads: the one the sheet's first card is about, else the app's first. */
export function homeCollection(bundle: Pick<AppBundle, "collections" | "components">, shown: readonly Comp[]) {
  const key = shown.map(collectionKey).find(Boolean);
  return bundle.collections.find((c) => c.key === key) ?? bundle.collections[0];
}

/**
 * A to-do table's Upcoming card: one on the table that marks entries done by a status value. Home lists that card's
 * own rows (upcomingRows in src/lib/records.ts, from the Overview batch), so "open" means what the card shows.
 */
export function todoCard(col: Collection, components: readonly Comp[]): Comp | null {
  return (
    components.find((c) => {
      if (c.type !== "upcoming" || collectionKey(c) !== col.key) return false;
      const cfg = c.config as Partial<UpcomingConfig>;
      return !!cfg.dateField && !!cfg.titleField && !!cfg.statusField && cfg.doneValue != null;
    }) ?? null
  );
}

/**
 * How a to-do row is finished from Home (records/mark-done.ts): the rule its card's config gives on the table's fields.
 * An Upcoming card's status select and done value (doneRule), or a template's to-do widget's done flag and when
 * (flagRule, the same rule its own tick uses). Null when the table cannot (a status that is not a select with the done
 * value among its choices, a widget without a boolean doneField, a widget that lists no to-dos), and then the row keeps
 * its plain circle.
 */
export function todoRule(col: Collection, card: Comp): DoneRule | null {
  if (card.type !== "widget") return doneRule(card.config as Partial<UpcomingConfig>, col.fields);
  const cfg = card.config as Partial<WidgetConfig>;
  if (!BAND_ITEMS.includes(cfg.kind ?? "")) return null;
  const flag = col.fields.find((f) => f.key === cfg.doneField);
  if (flag?.type !== "boolean") return null;
  return flagRule({ doneField: cfg.doneField, doneAtField: cfg.doneAtField }, col.fields);
}

/** The kinds of widget whose rows Home's band lists: a to-do's open items, else an entry list. */
const BAND_ITEMS = ["open_items", "item_board"];

/**
 * The widget whose rows Home's band lists for a table, for an app made from a template: its open to-dos (the "Today"
 * card's, else the board's; never a list of the ones waiting longest), else its entry list ("Recent transactions").
 * Null for an app without one: the band keeps its own read (todoCard, else the summary's today).
 */
export function bandSource(col: Collection, components: readonly Comp[]): Comp | null {
  const on = components.filter(
    (c) => c.type === "widget" && collectionKey(c) === col.key && !(c.config as Partial<WidgetConfig>).waitingDays,
  );
  const kind = (c: Comp) => (c.config as Partial<WidgetConfig>).kind ?? "";
  for (const k of BAND_ITEMS) {
    const found = on.find((c) => kind(c) === k);
    if (found) return found;
  }
  return on.find((c) => kind(c) === "entries") ?? null;
}

/** The band's tones for a due badge (dueBand): late red, today amber, later grey, as the list badges draw them. */
const BAND_TONE = { bad: "late", warn: "soon", neutral: "later" } as const;

/**
 * A row checked off on the band and on its way out (its check resting, then fading): the row as the band drew it and
 * the ids drawn above it then (nearest last), so it stays in place through its fade even once a read no longer returns
 * it (an open_items read leaves out done ones), below the nearest of them still drawn.
 */
export type LeavingRow = { item: TodayItem; above: readonly string[] };
/** The rows leaving, by id. */
export type Leaving = ReadonlyMap<string, LeavingRow>;
/** Nothing leaving. */
const NO_IDS: Leaving = new Map();

/** The ids drawn above `id` in `list`, nearest last: where a row checked now goes back while it fades (withLeaving). */
export function aboveOf(list: TodayList, id: string): string[] {
  const at = list.items.findIndex((i) => i.id === id);
  return at < 0 ? [] : list.items.slice(0, at).map((i) => i.id);
}

/**
 * `list` with every leaving row it no longer holds put back as it was: right below the nearest row drawn above it
 * that is still there (a leaving one put back too, so rows checked one after another keep their order), else first.
 */
export function withLeaving(list: TodayList, leaving: Leaving): TodayList {
  if (leaving.size === 0) return list;
  const items = [...list.items];
  const shown = new Set(items.map((i) => i.id));
  // Higher rows first (fewer above them), so a row's anchor that is leaving too is back before it.
  const missing = [...leaving.entries()].filter(([id]) => !shown.has(id)).sort(([, a], [, b]) => a.above.length - b.above.length);
  for (const [, { item, above }] of missing) {
    let at = 0;
    for (let k = above.length - 1; k >= 0; k--) {
      const i = items.findIndex((x) => x.id === above[k]);
      if (i >= 0) {
        at = i + 1;
        break;
      }
    }
    items.splice(at, 0, item);
  }
  return { ...list, items };
}

/**
 * The band's list from a widget's data: a to-do's open items, overdue first (openItems), each with its due badge ("1d
 * ago", "Today", "Tomorrow"; a list that rolls the earlier ones in, a "Today" card's, says where one came from in
 * grey instead: "from Tue"); an entry list's newest rows with their detail line and value ("Food · Cash", "RM 9.50").
 */
export function widgetList(
  col: Collection,
  widget: Comp,
  data: WidgetData,
  today: string,
  now: string,
  leaving: Leaving = NO_IDS,
): TodayList {
  const cfg = widget.config as WidgetConfig;
  if (data.kind === "open_items" || data.kind === "item_board") {
    // A row checked off here stays in place, as it was, while its check rests and it fades (`leaving`), though the
    // cached item already reads done (the change shows at once in every widget); then the band lets it go.
    // One the read no longer returns at all goes back from its snapshot, in its place (withLeaving).
    const items = leaving.size ? data.items.map((i) => (i.done && leaving.has(i.id) ? { ...i, done: false } : i)) : data.items;
    return withLeaving({
      kind: "todo",
      items: openItems(items, today).next.map((item) => {
        const due = !item.due
          ? null
          : cfg.period && item.due < today
            ? rolledDueText(now, { date: item.due, time: item.time })
            : dueBand(now, { date: item.due, time: item.time });
        return {
          id: item.id,
          title: itemTitle(item, cfg, col),
          meta: "",
          trailing: due?.label ?? "",
          late: due?.tone === "bad",
          due: due ? BAND_TONE[due.tone] : undefined,
        };
      }),
    }, leaving);
  }
  if (data.kind === "entries") {
    const amount = numericField(col.fields.find((f) => f.key === cfg.trailingField));
    return {
      kind: "log",
      items: data.rows.map((row) => {
        const line = entryLine(row, cfg, col, data.related);
        return {
          id: line.id,
          title: line.title,
          meta: line.meta,
          trailing: line.trailing,
          day: line.day,
          amount: amount ? numberOf(row.data[amount.key]) : null,
        };
      }),
      sum: amount ? (n) => valueText(n, amount) : undefined,
    };
  }
  return { kind: "log", items: [] };
}

/**
 * The entries a template app's band reads still hold, for pruning what the band hid (a row checked off, a row removed):
 * a hidden id stays hidden only while some read still lists it (onlyHeld). For a to-do widget only its OPEN rows count:
 * the widget's own and, only while the band is paging them (`paging`: the rows query is live), the table's pages'
 * (openItemsFromRows). A disabled rows query keeps stale pages (shared with My data, persisted), which would hold a row
 * checked off here as open for ever. So a to-do checked off here and later opened again (from the board's Done tab)
 * is listed again once the server says it is done. An entry list holds every row it read.
 */
export function widgetHeld(
  col: Collection,
  widget: Comp,
  data: WidgetData | null,
  tableRows: readonly TableRow[],
  paging: boolean,
  leaving: Leaving = NO_IDS,
): Set<string> {
  // A row on its way out (checked here, its check resting and fading) is held until it has left (onLeft).
  const ids = new Set<string>(leaving.keys());
  if (data && (data.kind === "open_items" || data.kind === "item_board")) {
    for (const r of data.items) if (!r.done) ids.add(r.id);
    const cfg = widget.config as WidgetConfig;
    if (paging && cfg.titleField && cfg.dueField && cfg.doneField) {
      const dueType = col.fields.find((f) => f.key === cfg.dueField)?.type;
      const fields = { titleField: cfg.titleField, dueField: cfg.dueField, doneField: cfg.doneField };
      for (const r of openItemsFromRows(tableRows, fields, dueType)) ids.add(r.id);
    }
    return ids;
  }
  if (data?.kind === "entries") for (const r of data.rows) ids.add(r.id);
  for (const r of tableRows) ids.add(r.id);
  return ids;
}

/**
 * A to-do widget's band list with the table's pages merged in (the band raised and paging past the widget's read):
 * the widget's own rows, then the pages' open rows it does not list, all in due order (widgetList). The cached pages
 * already show a check made here (useUpdateRecord patches them at once, and back on a refusal), so a to-do
 * checked off with the band down is done in them when the band is raised, before they are read again.
 */
export function pagedTodoList(
  col: Collection,
  widget: Comp,
  data: Extract<WidgetData, { kind: "open_items" | "item_board" }>,
  tableRows: readonly TableRow[],
  today: string,
  now: string,
  leaving: Leaving = NO_IDS,
): TodayList {
  const cfg = widget.config as WidgetConfig;
  const listed = new Set(data.items.map((i) => i.id));
  // A paged row on its way out stays as it was, open, like the widget's own (widgetList).
  const rows =
    leaving.size && cfg.doneField
      ? tableRows.map((r) => (leaving.has(r.id) ? { ...r, data: { ...r.data, [cfg.doneField as string]: false } } : r))
      : tableRows;
  const dueType = col.fields.find((f) => f.key === cfg.dueField)?.type;
  const rest =
    cfg.titleField && cfg.dueField && cfg.doneField
      ? openItemsFromRows(
          rows,
          { titleField: cfg.titleField, dueField: cfg.dueField, doneField: cfg.doneField },
          dueType,
          listed,
          // A list of what is due by its period's end pages on through those alone.
          dueBefore(cfg, today),
        )
      : [];
  return widgetList(col, widget, { ...data, items: [...data.items, ...rest] }, today, now, leaving);
}

/** `s` without the ids `held` no longer holds (the same set when it keeps them all). */
export function onlyHeld(s: ReadonlySet<string>, held: ReadonlySet<string>): ReadonlySet<string> {
  if ([...s].every((id) => held.has(id))) return s;
  return new Set([...s].filter((id) => held.has(id)));
}

export type TodayItem = {
  id: string;
  title: string;
  /** "Food · Cash · 10:42 am": the entry's choices and its time; empty for a to-do. */
  meta: string;
  /** The amount on the right, or a to-do's due badge ("7d left", "5h left", "Today", "3h ago"); empty for none. */
  trailing: string;
  /** What VoiceOver reads for `trailing` when it differs ("Due in 7 days", "Overdue by 3 hours"). */
  trailingLabel?: string;
  /** Past the due moment. */
  late?: boolean;
  /** A to-do's due badge tone (dueBadge: later, soon, late): its badge's colour. */
  due?: DueTone;
  /** The local day an entry is dated (YYYY-MM-DD), for the raised list's day headers; null without one. */
  day?: string | null;
  /** Its amount, summed into its day's header; null without one. */
  amount?: number | null;
};

/** What the Today list holds: a to-do table's open tasks, or any other table's entries. Its head reads "Recently in <app>". */
export type TodayList = {
  kind: "log" | "todo";
  items: TodayItem[];
  /** How a day's summed amounts read on its header ("RM 34.00"); without it the headers carry no total. */
  sum?: (n: number) => string;
};

/** A number field (an amount or a measure), whose values a day header can sum. */
function numericField<F extends { type: string }>(f: F | undefined): F | undefined {
  return f && (f.type === "currency" || f.type === "number") ? f : undefined;
}

function numberOf(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** One line of the raised entry list: a day's header (its label and total) or an entry under it. */
export type DayLine = { kind: "day"; day: string; label: string; total: string | null } | { kind: "item"; item: TodayItem };

/**
 * The raised entry list under day headers ("Today  RM 34.00", "Yesterday", "Mon, 19 Oct"), in the list's order (newest
 * first): a header where the day changes, carrying the sum of that day's entries the list holds (`sum`'s words; none
 * without it, nor for a day with fewer than two amounts, whose one row already shows it). Entries with no day sit under no header.
 */
export function dayLines(items: readonly TodayItem[], today: string, sum?: (n: number) => string): DayLine[] {
  // Labelled against the server's day (`today`, YYYY-MM-DD), as the rest of Home is: its midday (UTC), which is that
  // same day in the app's zone.
  const now = new Date(`${today}T12:00:00Z`);
  const out: DayLine[] = [];
  const totals = new Map<string, { n: number; count: number }>();
  for (const it of items) {
    if (!it.day) continue;
    const t = totals.get(it.day) ?? { n: 0, count: 0 };
    totals.set(it.day, it.amount != null ? { n: t.n + it.amount, count: t.count + 1 } : t);
  }
  let last: string | null | undefined;
  for (const it of items) {
    const day = it.day ?? null;
    if (day && day !== last) {
      const t = totals.get(day);
      // One amount alone is its row's own figure: the header would only repeat it.
      out.push({ kind: "day", day, label: dayLabel(day, now), total: sum && t && t.count > 1 ? sum(t.n) : null });
    }
    last = day;
    out.push({ kind: "item", item: it });
  }
  return out;
}

const filled = (v: unknown) => v != null && v !== "";

/**
 * A to-do table's Today list: its Upcoming card's rows (open entries, soonest due first, as the server reads them),
 * each with how long is left until it is due or how long ago it was (dueBadge, at `now`: appNow()).
 */
export function todoList(col: Collection, card: Comp, rows: readonly UpcomingRow[], now: string): TodayList {
  const { titleField, doneValue } = card.config as UpcomingConfig;
  const field = col.fields.find((f) => f.key === titleField);
  return {
    kind: "todo",
    items: rows.map((r) => {
      const badge = dueBadge(now, r, { done: doneValue != null && r.status === String(doneValue) });
      return {
        id: r.id,
        title: formatValue(r.title, field) || "Untitled",
        meta: "",
        trailing: badge?.label ?? "",
        trailingLabel: badge?.a11y,
        late: badge?.tone === "late",
        due: badge?.tone,
      };
    }),
  };
}

/**
 * Any other table's Today list, from its summary's `today` (todayEntries in src/lib/records.ts: today's newest entries
 * by its date field, read by the server; without a date field, the latest): each entry with its choices and time and
 * its amount. The list pulled open goes on into older entries (the table's pages): given `day` (today, YYYY-MM-DD) and
 * `now`, an entry dated another day says which ("Yesterday, 9:10 pm", "Fri, 9 Oct") where today's say only the time.
 */
export function todayList(
  col: Collection,
  today: { rows: ResponseOf<"collectionSummary">["today"]["rows"]; sum?: number | null },
  older?: { day: string; now: Date; grouped?: boolean },
): TodayList {
  const fields = [...col.fields].sort((a, b) => a.position - b.position);
  const dateField = fields.find((f) => f.key === col.dateFieldKey);
  const amountKey = pickAmountFieldKey(fields);
  const amount = fields.find((f) => f.key === amountKey);
  const choices = fields.filter((f) => f.type === "select");
  const numeric = numericField(amount);
  return {
    kind: "log",
    items: today.rows.map((r) => {
      const at = dateField?.type === "datetime" && filled(r.data[dateField.key]) ? String(r.data[dateField.key]) : null;
      const valid = at != null && !Number.isNaN(new Date(at).getTime());
      const clock = valid ? timeOfDay(at) : null;
      const day = entryDay(dateField, r.data, valid ? at : null);
      // Under day headers (the raised list) the day is the header's: the row keeps only its time.
      const time = older && !older.grouped ? withDay(clock, day, older) : clock;
      const picked = choices.map((f) => formatValue(r.data[f.key], f)).filter(Boolean);
      // Named by its words or its place (a run: "Taman Tasik Titiwangsa"); a table with neither (a drink: a time and
      // an amount) by its first choice, else its time. A place that is not the title joins the meta line.
      const named = fields.some(
        (f) => (f.type === "text" || f.type === "location") && filled(formatValue(r.data[f.key], f)),
      );
      const title = named ? entryName(fields, r.data) : (picked.shift() ?? time ?? col.label);
      const places = fields
        .filter((f) => f.type === "location")
        .map((f) => formatValue(r.data[f.key], f))
        .filter((p) => p && p !== title);
      const meta = [...picked, ...places, named || title !== time ? time : null].filter(Boolean);
      return {
        id: r.id,
        title,
        meta: meta.join(" · "),
        trailing: amount && filled(r.data[amount.key]) ? formatValue(r.data[amount.key], amount) : "",
        day,
        amount: numeric ? numberOf(r.data[numeric.key]) : null,
      };
    }),
    sum: numeric ? (n) => formatValue(n, numeric) : undefined,
  };
}

/** The local day an entry is dated (YYYY-MM-DD), from a datetime's instant or a date's own text; null without one. */
function entryDay(field: Collection["fields"][number] | undefined, data: Record<string, unknown>, at: string | null) {
  if (at) return dayKey(at);
  const v = field ? data[field.key] : null;
  return field?.type === "date" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

/** An entry's time with its day in front when that is not today ("Yesterday, 9:10 pm"); today's keep just the time. */
function withDay(time: string | null, day: string | null, older: { day: string; now: Date }): string | null {
  if (!day || day === older.day) return time;
  const label = dayLabel(day, older.now);
  return time ? `${label}, ${time}` : label;
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * The sheet's date for a YYYY-MM-DD day, as it heads the sheet: the weekday in full ("Tuesday") over the day and month
 * ("20 October"). Calendar numbers only, no time zone.
 */
export function homeDate(day: string): { weekday: string; date: string } {
  const [y, m, d] = day.split("-").map(Number);
  return {
    weekday: WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()],
    date: `${d} ${MONTH_NAMES[m - 1]}`,
  };
}

/**
 * Routed and not saved yet: the entry is in its table for good but still being filled in (the queue adds the capture's
 * `result` to the same card once the save lands). The floating card has already said "Saved to Money" and flown off;
 * Home keeps its row, ring and all, until the entry itself is listed.
 */
export const stillSaving = (card: CaptureCard) => card.state === "filed" && !!card.routed && !card.result;

/**
 * A capture row's status on Home, in the floating card's own words (cardStatus), so an entry reads the same wherever it
 * is shown: why it waits to be sent, the step the server is really on ("Understanding what you want", "Choosing where to
 * save"), then how it ended, in the words its Notifications row uses ("Saved to Expenses", "Choose where to save",
 * "Discarded", "Couldn't save"). Still saving, the row says so as Notifications does ("Saving…").
 */
export function homeStage(card: CaptureCard): string {
  return stillSaving(card) ? NOTIFICATION_STATUS.working : cardStatus(card);
}
