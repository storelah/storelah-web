// The pure half of Home (app/(tabs)/apps/index.tsx): which of an app's Overview cards its top sheet shows, which table
// its Today card reads, what that card lists, and the words a capture row shows. No React, so it is tested alone.
import type { ResponseOf } from "@storelah/shared/api/contracts";
import { formatValue, MONTHS } from "@storelah/shared/format";
import { timeOfDay } from "@storelah/shared/logs/days";
import type { UpcomingRow } from "@storelah/shared/records/component-data";
import type { UpcomingConfig } from "@storelah/shared/registry/components";
import { pickAmountFieldKey } from "@storelah/shared/registry/fields";
import { upcomingRelative } from "@storelah/shared/render/upcoming";
import type { CaptureCard } from "@storelah/shared/capture/queue-core";
import { NOTIFICATION_STATUS } from "@storelah/shared/logs/notification";

import { cardStatus, entryName } from "@/features/capture/JobCardStack";
import type { AppBundle } from "@/lib/api/queries/apps";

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

export type TodayItem = {
  id: string;
  title: string;
  /** "Food · Cash · 10:42 am": the entry's choices and its time; empty for a to-do. */
  meta: string;
  /** The amount on the right, or a to-do's due day ("Today", "Tomorrow", "Sat", "2d overdue"). */
  trailing: string;
  /** The due day is past. */
  late?: boolean;
  /** A to-do's due day as upcomingRelative tones it (late, today, later): its badge's colour. */
  due?: "bad" | "warn" | "neutral";
};

export type TodayList =
  | { kind: "log"; label: string; total: string | null; items: TodayItem[] }
  | { kind: "todo"; label: string; total: string; items: TodayItem[] };

const filled = (v: unknown) => v != null && v !== "";

/**
 * A to-do table's Today list: its Upcoming card's rows (open entries, soonest due first, as the server reads them),
 * each with how far away it is due, headed "To do · 3 open" (every open entry in the card's window, not just these).
 */
export function todoList(col: Collection, card: Comp, rows: readonly UpcomingRow[], today: string): TodayList {
  const { titleField } = card.config as UpcomingConfig;
  const field = col.fields.find((f) => f.key === titleField);
  return {
    kind: "todo",
    label: "To do",
    total: `${rows[0]?.total ?? 0} open`,
    items: rows.map((r) => {
      const rel = upcomingRelative(today, r);
      return {
        id: r.id,
        title: formatValue(r.title, field) || "Untitled",
        meta: "",
        trailing: rel.label,
        late: rel.tone === "bad",
        due: rel.tone,
      };
    }),
  };
}

/**
 * Any other table's Today list, from its summary's `today` (todayEntries in src/lib/records.ts: today's newest entries
 * by its date field and the day's sum over all of them, read by the server): each entry with its choices and time and
 * its amount, headed "Saved today · RM 121.00"; without a date field, the latest ("Latest saved").
 */
export function todayList(col: Collection, today: ResponseOf<"collectionSummary">["today"]): TodayList {
  const fields = [...col.fields].sort((a, b) => a.position - b.position);
  const dateField = fields.find((f) => f.key === col.dateFieldKey);
  const amountKey = pickAmountFieldKey(fields);
  const amount = fields.find((f) => f.key === amountKey);
  const choices = fields.filter((f) => f.type === "select");
  return {
    kind: "log",
    label: dateField ? "Saved today" : "Latest saved",
    total: amount && today.sum != null ? formatValue(today.sum, amount) : null,
    items: today.rows.map((r) => {
      const at = dateField?.type === "datetime" && filled(r.data[dateField.key]) ? String(r.data[dateField.key]) : null;
      const time = at && !Number.isNaN(new Date(at).getTime()) ? timeOfDay(at) : null;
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
      };
    }),
  };
}

const MONTH_NAME = (() => {
  try {
    const f = new Intl.DateTimeFormat("en-MY", { month: "long", timeZone: "UTC" });
    return (month: number) => f.format(new Date(Date.UTC(2026, month - 1, 1)));
  } catch {
    return (month: number) => MONTHS[month - 1];
  }
})();

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A day of the month as it is said: 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st, 22nd, 23rd … 31st. */
export function ordinalDay(day: number): string {
  const teen = day % 100 >= 11 && day % 100 <= 13;
  const suffix = teen ? "th" : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[day % 10] ?? "th");
  return `${day}${suffix}`;
}

/**
 * The sheet's date for a YYYY-MM-DD day, as it heads the sheet: the weekday in full ("Tuesday") over the day and month
 * ("20th October"). Calendar numbers only, no time zone.
 */
export function homeDate(day: string): { weekday: string; date: string } {
  const [y, m, d] = day.split("-").map(Number);
  return {
    weekday: WEEKDAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()],
    date: `${ordinalDay(d)} ${MONTH_NAME(m)}`,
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
