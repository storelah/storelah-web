// What a row's preview says (`poc.html` v70 viewSheet, tdView, entry-view), from its table's `data.view`: its title, a
// to-do's done or an entry's amount, the lines that matter, and the rest under "Show more". Pure, so it is tested alone.
import { APP_TZ, localIso } from "@storelah/shared/clock";
import { clockTime, relativeTime } from "@storelah/shared/format";
import { addDays, monthName } from "@storelah/shared/money/ymd";
import { isYes } from "@storelah/shared/records/filters";
import { shownValue, type TableField } from "@storelah/shared/templates/data-view";
import type { TableView, TableViewRow } from "@storelah/shared/templates/spec";

import { dayWord } from "@/features/home/today";
import type { TableRow } from "@/lib/api/queries/rows";

/**
 * One line of the preview: its label and what it reads (`text`); `late` for a to-do still to do on a day passed;
 * `stacked` for a long note, its label over its words, which wrap (`board-v60` `.mrow.note`).
 */
export type ViewLine = { label: string; text: string; late: boolean; stacked?: boolean };

/** A text value longer than this, or of more than one line, reads under its label rather than beside it. */
const BESIDE_MAX = 28;

export type RowViewModel = {
  title: string;
  /** An entry's amount, "RM 8.50" or "−RM 200.00"; "" with none. */
  amount: string;
  /** A to-do's done, when the preview has its tick; null without one. */
  done: boolean | null;
  rows: ViewLine[];
  more: ViewLine[];
};

export type ViewContext = {
  fields: readonly TableField[];
  /** The app's name and the table's, for "Saved in": "To-do › Work". */
  app: string;
  table: string;
  /** The server's day, and now (ms), for "Today", "Overdue" and "10 min ago". */
  today: string;
  now: number;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A to-do's day: "Today", "Tomorrow", else "Fri 13 November" (`poc.html` tdDayWord). */
function todoDay(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  return `${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${Number(date.slice(8, 10))} ${monthName(date)}`;
}

/** The time of day a stored moment was, on the app zone's clock: "1.23 pm" (`poc.html` timeWord). */
function timeOfDay(iso: string): string {
  const [h, m] = localIso(APP_TZ, new Date(iso)).slice(11, 16).split(":").map(Number);
  return `${h % 12 || 12}.${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

const dateOf = (value: unknown): string | null =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;

/** One line, or null when it has nothing to say (an undated to-do's When, a Work to-do with no type). */
function lineOf(spec: TableViewRow, row: TableRow, view: TableView, ctx: ViewContext): ViewLine | null {
  const fieldOf = (key: string) => ctx.fields.find((f) => f.key === key);
  const line = (label: string, text: string, late = false): ViewLine | null => (text ? { label, text, late } : null);
  if ("when" in spec) {
    const date = dateOf(row.data[spec.when.date]);
    if (!date) return null;
    const time = spec.when.time ? row.data[spec.when.time] : null;
    const late = !!view.tick && !isYes(row.data[view.tick]) && date < ctx.today;
    const at = typeof time === "string" && time ? `, ${clockTime(time)}` : "";
    return line(spec.label, `${late ? "Overdue · " : ""}${todoDay(date, ctx.today)}${at}`, late);
  }
  if ("logged" in spec) {
    const day = dayWord(dateOf(row.data[spec.logged]), ctx.today);
    return line(spec.label, row.createdAt && day ? `${day}, ${timeOfDay(row.createdAt)}` : day);
  }
  if ("meta" in spec) {
    switch (spec.meta) {
      case "saved_in":
        return line(spec.label, `${ctx.app} › ${ctx.table}`);
      // Times the person can't change, relative to now (R44 §3): "10 min ago", "Yesterday, 8:17 pm", "13 Nov, 8:17 pm".
      case "added":
        return line(spec.label, row.createdAt ? relativeTime(row.createdAt, ctx.now) : "");
      case "edited": {
        const at = row.updatedAt ?? row.createdAt;
        return line(spec.label, at ? relativeTime(at, ctx.now) : "");
      }
      case "added_by":
        return line(spec.label, row.source === "app" ? "The app" : "You");
    }
  }
  const field = fieldOf(spec.field);
  if (!field) return null;
  const text = shownValue(field, row.data[spec.field]);
  const shown = line(spec.label ?? field.label ?? field.key, text);
  return shown && field.type === "text" && (text.length > BESIDE_MAX || text.includes("\n"))
    ? { ...shown, stacked: true }
    : shown;
}

/** The preview of `row`, as its table's `view` says it. */
export function rowView(view: TableView, row: TableRow, ctx: ViewContext): RowViewModel {
  const amountField = view.amount ? ctx.fields.find((f) => f.key === view.amount) : undefined;
  const lines = (specs: readonly TableViewRow[]) =>
    specs.map((s) => lineOf(s, row, view, ctx)).filter((l): l is ViewLine => l !== null);
  const title = row.data[view.title];
  return {
    title: title == null ? "" : String(title),
    amount: amountField && view.amount ? shownValue(amountField, row.data[view.amount]) : "",
    done: view.tick ? isYes(row.data[view.tick]) : null,
    rows: lines(view.rows),
    more: lines(view.more),
  };
}
