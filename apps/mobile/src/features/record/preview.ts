// What a row's preview says (`poc.html` viewSheet, tdView, entry-view, round 45), from its table's `data.view`: its
// title, a to-do's done or an entry's amount, its plain lines (a note), its badges ("Food", "Due today, 8 pm"), and the
// rest under "Show more" ("Last edited: 5 hr ago"). Pure, so it is tested alone.
import { clockTime, relativeTime } from "@storelah/shared/format";
import { addDays, dayMonth } from "@storelah/shared/money/ymd";
import { isYes } from "@storelah/shared/records/filters";
import { shownValue, type TableField } from "@storelah/shared/templates/data-view";
import type { TableView, TableViewRow } from "@storelah/shared/templates/spec";

import { dayWord } from "@/features/home/today";
import type { TableRow } from "@/lib/api/queries/rows";

/**
 * One line or badge of the preview: its label and what it reads (`text`); `late` for a to-do still to do on a day
 * passed; `strong` for the choice its spec singles out (a to-do's "High priority", in the app's ink). A line and a badge
 * show only their words; a line under "Show more" reads "Label: words".
 */
export type ViewLine = { label: string; text: string; late: boolean; strong?: boolean };

export type RowViewModel = {
  title: string;
  /** An entry's amount, "RM 8.50" or "−RM 200.00"; "" with none. */
  amount: string;
  /** A to-do's done, when the preview has its tick; null without one. */
  done: boolean | null;
  /** Plain lines under the title, no label (a note). */
  rows: ViewLine[];
  /** Badges under them: "Food", a spend's day ("Today", "Thu 5 Nov"), "Due today, 8 pm", "Work". */
  badges: ViewLine[];
  more: ViewLine[];
};

export type ViewContext = {
  fields: readonly TableField[];
  /** The app's name and the table's: the `table` badge ("Work"), and an older preview's "Saved in" ("To-do › Work"). */
  app: string;
  table: string;
  /** The server's day, and now (ms), for "Today", "Overdue" and "10 min ago". */
  today: string;
  now: number;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A to-do's day: "Today", "Tomorrow", else "Fri 13 Nov" (`poc.html` tdDayWord). */
function todoDay(date: string, today: string): string {
  if (date === today) return "Today";
  if (date === addDays(today, 1)) return "Tomorrow";
  return `${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${dayMonth(date)}`;
}

const dateOf = (value: unknown): string | null =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;

/**
 * One line, or null when it has nothing to say (an undated to-do's due date, a Work to-do with no type). A `when` badge
 * leads with its label ("Due today, 8 pm", "Due Fri 13 Nov"); a late one reads "Overdue since 13 Nov".
 */
function lineOf(spec: TableViewRow, row: TableRow, view: TableView, ctx: ViewContext, badge = false): ViewLine | null {
  const fieldOf = (key: string) => ctx.fields.find((f) => f.key === key);
  const line = (label: string, text: string, late = false): ViewLine | null => (text ? { label, text, late } : null);
  if ("when" in spec) {
    const date = dateOf(row.data[spec.when.date]);
    if (!date) return null;
    const time = spec.when.time ? row.data[spec.when.time] : null;
    const late = !!view.tick && !isYes(row.data[view.tick]) && date < ctx.today;
    if (late) return line(spec.label, `Overdue since ${dayMonth(date)}`, true);
    const at = typeof time === "string" && time ? `, ${clockTime(time)}` : "";
    const day = todoDay(date, ctx.today);
    const lead = badge ? `${spec.label} ${/^To(day|morrow)$/.test(day) ? day.toLowerCase() : day}` : day;
    return line(spec.label, `${lead}${at}`);
  }
  if ("logged" in spec) {
    // The day only, as the board's dayWordY: "Today", "Yesterday", "Thu 5 Nov", with its year when not this one.
    const date = dateOf(row.data[spec.logged]);
    const day = dayWord(date, ctx.today);
    return line(
      spec.label,
      date && day && date.slice(0, 4) !== ctx.today.slice(0, 4) ? `${day} ${date.slice(0, 4)}` : day,
    );
  }
  if ("meta" in spec) {
    switch (spec.meta) {
      case "saved_in":
        return line(spec.label, `${ctx.app} › ${ctx.table}`);
      case "table":
        return line(spec.label, ctx.table);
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
  // Revision 9 (round 51): a row without a value reads as the spec's `or` ("Normal priority" for a to-do from before
  // priority), its words followed by its `suffix`, and the `strong` choice marked.
  const raw = row.data[spec.field];
  const value = (raw == null || raw === "") && spec.or ? spec.or : raw;
  const text = shownValue(field, value).trim();
  const shown = line(spec.label ?? field.label ?? field.key, text && spec.suffix ? `${text}${spec.suffix}` : text);
  return shown && spec.strong !== undefined && value === spec.strong ? { ...shown, strong: true } : shown;
}

/** The preview of `row`, as its table's `view` says it. */
export function rowView(view: TableView, row: TableRow, ctx: ViewContext): RowViewModel {
  const amountField = view.amount ? ctx.fields.find((f) => f.key === view.amount) : undefined;
  const lines = (specs: readonly TableViewRow[] = [], badge = false) =>
    specs.map((s) => lineOf(s, row, view, ctx, badge)).filter((l): l is ViewLine => l !== null);
  const title = row.data[view.title];
  return {
    title: title == null ? "" : String(title),
    amount: amountField && view.amount ? shownValue(amountField, row.data[view.amount]) : "",
    done: view.tick ? isYes(row.data[view.tick]) : null,
    rows: lines(view.rows),
    badges: lines(view.badges, true),
    more: lines(view.more),
  };
}
