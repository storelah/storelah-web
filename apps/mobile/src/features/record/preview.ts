// What a row's preview says (`poc.html` viewSheet, tdView, entry-view, round 45), from its table's `data.view`: its
// title, a to-do's done or an entry's amount, its plain lines (a note), its badges ("Food", "Due today, 8 pm"), and the
// rest under "View info" ("Last edited: 5 hr ago"); and a commitment's, from its app's money facts (`n-commit`). Pure,
// so it is tested alone.
import { colonClock, dueOn, OVERDUE } from "@storelah/shared/day-first";
import { clockTime, relativeTime } from "@storelah/shared/format";
import { senText } from "@storelah/shared/money/currency";
import { commitmentUntil } from "@storelah/shared/money/draft";
import type { CommitmentRow } from "@storelah/shared/money/values";
import { addDays, dayMonth, monthShort, yearOf, type Ymd } from "@storelah/shared/money/ymd";
import { isYes } from "@storelah/shared/records/filters";
import { shownValue, type TableField } from "@storelah/shared/templates/data-view";
import type { TableView, TableViewRow } from "@storelah/shared/templates/spec";

import { dayWord } from "@/features/home/today";
import type { TableRow } from "@/lib/api/queries/rows";

/**
 * One line or badge of the preview: its label and what it reads (`text`); `late` for a to-do still to do on a day
 * passed; `empty` for a badge saying there's nothing (round 97: "No due date", in the quiet ink). A line and a badge
 * show only their words; a line under "View info" reads "Label: words".
 */
export type ViewLine = { label: string; text: string; late: boolean; empty?: boolean };

export type RowViewModel = {
  title: string;
  /** An entry's amount, "RM 8.50" or "−RM 200.00"; "" with none. */
  amount: string;
  /** A to-do's done, when the preview has its tick; null without one. */
  done: boolean | null;
  /** Plain lines under the title, no label (a note). */
  rows: ViewLine[];
  /** Its one badge (round 97): a to-do's due ("Due today, 8 pm", "No due date"), a spend's "Food", "Money in". */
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
 * One line, or null when it has nothing to say (an undated to-do's due date with no `none` words, a Work to-do with no
 * type). A `when` badge says it in the one due wording (round 93, shared day-first.ts dueOn): "Due today, 8 pm", "Due
 * tomorrow", "Due 27 Nov"; a late one "Overdue, 13 Nov, 8 pm" (round 97: Overdue keeps its date); an undated one its
 * `none` words, quiet ("No due date").
 */
function lineOf(spec: TableViewRow, row: TableRow, view: TableView, ctx: ViewContext, badge = false): ViewLine | null {
  const fieldOf = (key: string) => ctx.fields.find((f) => f.key === key);
  const line = (label: string, text: string, late = false): ViewLine | null => (text ? { label, text, late } : null);
  if ("when" in spec) {
    const date = dateOf(row.data[spec.when.date]);
    if (!date) return badge && spec.none ? { label: spec.label, text: spec.none, late: false, empty: true } : null;
    const time = spec.when.time ? row.data[spec.when.time] : null;
    const late = !!view.tick && !isYes(row.data[view.tick]) && date < ctx.today;
    // Round 93: a time that can't be on a clock (an older build's "06:86") is none: clockTime and colonClock say "".
    const clock = typeof time === "string" ? colonClock(time) : "";
    if (late)
      return line(spec.label, badge ? `${OVERDUE}, ${dayMonth(date)}${clock ? `, ${clock}` : ""}` : OVERDUE, true);
    if (badge) return line(spec.label, dueOn(date, ctx.today, clock));
    const at = typeof time === "string" ? clockTime(time) : "";
    return line(spec.label, `${todoDay(date, ctx.today)}${at ? `, ${at}` : ""}`);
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
  // Revision 9 (round 51): the spec's `or` is the choice a row without a value has (Normal, for a to-do from before
  // priority). Round 93 (founder: "Normal priority has no label"): as a badge that choice says nothing, a row with no
  // value too; any other reads with its `suffix` ("High priority"). Under View info (round 97) it reads as that choice,
  // "Priority: Normal". The spec's `strong` choice is drawn as the rest (board v110).
  const stored = row.data[spec.field];
  const none = stored == null || stored === "";
  if (spec.or && badge && (none || stored === spec.or)) return null;
  const raw = spec.or && none ? spec.or : stored;
  const text = shownValue(field, raw).trim();
  return line(spec.label ?? field.label ?? field.key, text && spec.suffix ? `${text}${spec.suffix}` : text);
}

/** The label a line of the view reads under (its ViewLine's): the spec's own, else its field's label, else its key. */
export function lineLabel(spec: TableViewRow, fields: readonly TableField[]): string {
  if (!("field" in spec)) return spec.label;
  const field = fields.find((f) => f.key === spec.field);
  return spec.label ?? field?.label ?? spec.field;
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

/** "Mar 2026" */
const monthYear = (date: Ymd) => `${monthShort(date)} ${yearOf(date)}`;

/**
 * A commitment's preview (board v127 `SHEETS["n-commit"]`, opened from Notifications' Coming up): its name and amount
 * ("RM 50.00"), then its one badge (round 97), "Day 5 each month" (or "Last day each month"); "View info" folds "From:
 * Mar 2026" and "Until: Jun 2027" or "Until: Ongoing", its end the day before a newer row of its name starts, else its
 * own (`commitmentUntil`). It changes through Settings.
 */
export function commitmentView(
  row: CommitmentRow,
  commitments: readonly CommitmentRow[],
  currency?: string | null,
): RowViewModel {
  const until = commitmentUntil(commitments, row);
  const line = (label: string, text: string): ViewLine => ({ label, text, late: false });
  return {
    title: row.what,
    amount: row.amount === null ? "" : senText(row.amount, { currency, style: "cents" }),
    done: null,
    rows: [],
    badges: [line("Day", row.day === "last" ? "Last day each month" : `Day ${row.day} each month`)],
    more: [line("From", monthYear(row.from)), line("Until", until ? monthYear(until) : "Ongoing")],
  };
}
