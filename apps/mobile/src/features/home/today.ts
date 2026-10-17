// The pure half of Home (app/(tabs)/apps/index.tsx): which of an app's Overview cards its top sheet shows, which table
// its Today card reads, what that card lists, and the words a capture row shows. No React, so it is tested alone.
import { addDays } from "@storelah/shared/clock";
import { formatValue, MONTHS, WEEKDAYS } from "@storelah/shared/format";
import { dayKey, timeOfDay } from "@storelah/shared/logs/days";
import { UPCOMING_DEFAULTS, type UpcomingConfig } from "@storelah/shared/registry/components";
import { upcomingRelative } from "@storelah/shared/render/upcoming";
import type { CaptureCard } from "@storelah/shared/capture/queue-core";

import { cardStatus, entryName, sendingLabel } from "@/features/capture/JobCardStack";
import type { AppBundle } from "@/lib/api/queries/apps";
import type { TableRow } from "@/lib/api/queries/rows";

type Comp = AppBundle["components"][number];
type Collection = AppBundle["collections"][number];
type Field = Collection["fields"][number];

/** A figure: the first card the sheet shows. */
const FIGURES = new Set(["summary_card", "goal", "streak"]);
/**
 * A short picture of the same data: the second. Views that grow with the data (a chart, a board, a calendar, a table,
 * a ranking) stay on the app page: the sheet is a glance, not a dashboard.
 */
const DETAILS = new Set(["burndown", "upcoming", "goal", "streak", "summary_card"]);

/**
 * The Overview cards Home's sheet shows for an app, in the app's order of importance for a glance: its first figure
 * (a summary, a goal, a streak), then the first card after it that pictures its data (a budget line, what is due, a
 * chart). Two at most; fewer when the app has fewer.
 */
export function glanceComponents(components: readonly Comp[]): Comp[] {
  const figure = components.find((c) => FIGURES.has(c.type));
  const detail = components.find((c) => c !== figure && DETAILS.has(c.type) && !FIGURES.has(c.type));
  const rest = components.find((c) => c !== figure && c !== detail && DETAILS.has(c.type));
  return [figure, detail ?? rest].filter((c): c is Comp => c != null);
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
 * A to-do table: an Upcoming card on it marks entries done by a status value. Its `overdueDays` bounds how far back an
 * unfinished entry still counts, as the card's own query does (upcomingRows in src/lib/records.ts).
 */
type TodoShape = Pick<UpcomingConfig, "dateField" | "titleField"> & {
  statusField: string;
  doneValue: string;
  overdueDays: number;
};

function todoShape(col: Collection, components: readonly Comp[]): TodoShape | null {
  for (const c of components) {
    if (c.type !== "upcoming" || collectionKey(c) !== col.key) continue;
    const cfg = c.config as Partial<UpcomingConfig>;
    if (cfg.dateField && cfg.titleField && cfg.statusField && cfg.doneValue != null) {
      const { dateField, titleField, statusField, doneValue } = cfg;
      const overdueDays = cfg.overdueDays ?? UPCOMING_DEFAULTS.overdueDays;
      return { dateField, titleField, statusField, doneValue, overdueDays };
    }
  }
  return null;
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
};

export type TodayList =
  | { kind: "log"; label: string; total: string | null; items: TodayItem[] }
  | { kind: "todo"; label: string; total: string; items: TodayItem[] };

const filled = (v: unknown) => v != null && v !== "";

/** The calendar day of a date or date-and-time value, in the app's time zone. */
function dayOf(value: unknown, field: Field): string | null {
  if (!filled(value)) return null;
  const s = String(value);
  if (field.type === "date") return s.slice(0, 10);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : dayKey(d);
}

/**
 * What Home's Today card lists for a table (`rows` newest first, `today` the server's day):
 *
 *  - a to-do table (an Upcoming card marks it done by a status): the open entries, soonest due first, each with how
 *    far away it is due, headed "To do · 3 open";
 *  - any other table: today's entries by its date field, newest first, each with its choices and time and its amount,
 *    headed "Today · RM 121.00" (the day's sum of its money or number field); without a date field, the latest.
 */
export function todayList(
  col: Collection,
  components: readonly Comp[],
  rows: readonly TableRow[],
  today: string,
): TodayList {
  const fields = [...col.fields].sort((a, b) => a.position - b.position);
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const todo = todoShape(col, components);
  if (todo) {
    const titleField = byKey.get(todo.titleField);
    const dueField = byKey.get(todo.dateField);
    // The card's window: an unfinished entry due before it has gone stale (a missed dose) and is no longer open.
    const from = addDays(today, -todo.overdueDays);
    const open = rows
      .filter((r) => r.data[todo.statusField] !== todo.doneValue)
      .map((r) => ({ r, due: dueField ? dayOf(r.data[todo.dateField], dueField) : null }))
      .filter(({ due }) => due == null || due >= from)
      .sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));
    return {
      kind: "todo",
      label: "To do",
      total: `${open.length} open`,
      items: open.map(({ r, due }) => {
        const rel = due ? upcomingRelative(today, { date: due, overdue: false }) : null;
        return {
          id: r.id,
          title: formatValue(r.data[todo.titleField], titleField) || entryName(fields, r.data),
          meta: "",
          trailing: rel?.label ?? "",
          late: rel?.tone === "bad",
        };
      }),
    };
  }

  const dateField = byKey.get(col.dateFieldKey ?? "") ?? fields.find((f) => f.type === "date" || f.type === "datetime");
  const amount = fields.find((f) => f.type === "currency") ?? fields.find((f) => f.type === "number");
  const choices = fields.filter((f) => f.type === "select");
  const todays = dateField ? rows.filter((r) => dayOf(r.data[dateField.key], dateField) === today) : rows;
  const sum = amount
    ? todays.reduce((s, r) => {
        const n = Number(r.data[amount.key]);
        return Number.isFinite(n) ? s + n : s;
      }, 0)
    : null;
  return {
    kind: "log",
    label: dateField ? "Today" : "Latest",
    total: amount && sum != null && dateField ? formatValue(Math.round(sum * 100) / 100, amount) : null,
    items: todays.map((r) => {
      const at = dateField?.type === "datetime" && filled(r.data[dateField.key]) ? String(r.data[dateField.key]) : null;
      const time = at && !Number.isNaN(new Date(at).getTime()) ? timeOfDay(at) : null;
      const picked = choices.map((f) => formatValue(r.data[f.key], f)).filter(Boolean);
      // Named by its words; a table with none (a drink: a time and an amount) by its first choice, else its time.
      const named = fields.some((f) => f.type === "text" && filled(r.data[f.key]));
      const title = named ? entryName(fields, r.data) : (picked.shift() ?? time ?? col.label);
      const meta = [...picked, named || title !== time ? time : null].filter(Boolean);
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

/** The sheet's date row for a YYYY-MM-DD day: "Thu", "October", "16". Calendar numbers only, no time zone. */
export function homeDate(day: string): { weekday: string; month: string; day: string } {
  const [y, m, d] = day.split("-").map(Number);
  return { weekday: WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()], month: MONTH_NAME(m), day: String(d) };
}

/**
 * A capture row's status word on Home, shorter than the floating card's sentence (cardStatus): "Thinking" until the
 * server knows what was said, "Choosing app" while the decision model picks the app and table, "Saving" once it has,
 * then how it ended. Waiting to send says why, as the card does.
 */
export function homeStage(card: CaptureCard): string {
  switch (card.state) {
    case "sending":
      return sendingLabel(card);
    case "thinking":
      switch (card.stage) {
        case "understanding":
        case "deciding":
        case "filing":
          return "Choosing app";
        case "routed":
        case "extracting":
        case "saving":
          return "Saving";
        default:
          return "Thinking";
      }
    default:
      return cardStatus(card);
  }
}
