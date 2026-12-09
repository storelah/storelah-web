/**
 * How Data lists a table with a `data` config (docs/architecture/template-foundation.md "Data", `poc.html` tableModel and
 * tdDataView): its columns, order and cells, the words search looks through, and column widths. Pure, over a table's
 * rows and, for its computed columns, the money engine's facts. Apps with no `data` keep today's grid.
 */
import { clockTime } from "../format";
import { commitmentUntil, fullDay, planUntil, rm2 } from "../money/draft";
import { shownOf } from "../money/calendar";
import { currencyOf } from "../money/currency";
import type { CommandFacts } from "../money/commands";
import { notePlain } from "../notes/rich";
import { isYes } from "../records/filters";
import { dayWord, monthName } from "../money/ymd";
import type { TableData } from "./spec";

export type TableField = {
  key: string;
  label?: string;
  type: string;
  options: { unit?: string; choices?: readonly { value: string; label: string }[]; [k: string]: unknown };
};
export type TableRowInput = { id: string; seq: number; source: string; data: Record<string, unknown> };

/** A column: its label, whether its figures sit right, and whether it's a yes or no Data draws as a tick (tdDataView). */
export type TableColumn = { label: string; right: boolean; tick: boolean };
export type TableRowModel = {
  id: string;
  seq: number;
  cells: string[];
  /** The whole row as VoiceOver reads it. */
  said: string;
  /** The app added it, so it's read only and has no swipe. */
  app: boolean;
};
export type TableModel = { columns: TableColumn[]; rows: TableRowModel[] };

/** Each table's `data`, by key, from what an app keeps of its template. Empty for an app with none. */
export function tableDataOf(config: unknown): Record<string, TableData> {
  const data = (config as { data?: unknown } | null | undefined)?.data;
  return data && typeof data === "object" ? (data as Record<string, TableData>) : {};
}

/** The app's lists (`layout.lists`, To-do's Work and Personal), by table key, from what it keeps of its template. */
export function listsOf(config: unknown): string[] {
  const lists = (config as { layout?: { lists?: unknown } } | null | undefined)?.layout?.lists;
  return Array.isArray(lists) ? (lists as string[]) : [];
}

/** Who added a row: "App", or "You" for anything a person or Claude did. */
export const addedByWord = (source: string): string => (source === "app" ? "App" : "You");

/** A stored value as Data shows it. The rows route's `?q=` matches these same words (src/lib/records.ts shownText). */
export function shownCell(field: TableField, value: unknown): string {
  if (value == null || value === "") return "";
  switch (field.type) {
    case "currency": {
      const n = Number(value);
      return `${n < 0 ? "−" : ""}${rm2(Math.round(Math.abs(n) * 100))}`;
    }
    case "number": {
      const unit = field.options.unit;
      return `${String(value)}${unit ? (unit === "%" ? unit : ` ${unit}`) : ""}`;
    }
    case "date":
      return fullDay(String(value).slice(0, 10));
    case "select":
      return field.options.choices?.find((c) => c.value === value)?.label ?? String(value);
    case "boolean":
      return isYes(value) ? "Yes" : "";
    default:
      return String(value);
  }
}

/** A date with its time, as a to-do's When reads (`poc.html` tdDataView): "15 November, 8 pm", "16 November"; none without a date. */
export function whenCell(date: unknown, time: unknown): string {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(date)) return "";
  const day = `${Number(date.slice(8, 10))} ${monthName(date.slice(0, 10))}`;
  const at = typeof time === "string" ? clockTime(time) : "";
  return at ? `${day}, ${at}` : day;
}

/**
 * A stored value as a drawer or a list shows it on its own, out of its column: an amount with its currency's prefix (the
 * field's own, else `currency`, else ringgit: "RM 12.50", "S$12.50"), after its "−".
 */
export function shownValue(field: TableField, value: unknown, currency?: string | null): string {
  const shown = shownCell(field, value);
  if (field.type !== "currency" || !shown) return shown;
  const own = field.options?.currency;
  const prefix = currencyOf(typeof own === "string" ? own : currency).prefix;
  return shown.replace(/^(−?)/, `$1${prefix}`);
}

const COMPUTED_LABEL = { on: "Due", until: "Until", shown_from: "From" } as const;
const WHEN_LABEL = "When";

type DataColumn = TableData["columns"][number];

function computedCell(kind: keyof typeof COMPUTED_LABEL, id: string, facts: CommandFacts | null): string {
  if (!facts) return "";
  const commitment = facts.commitments.find((c) => c.id === id);
  const plan = facts.plan.find((p) => p.id === id);
  if (kind === "on") return commitment ? dayWord(commitment.day) : "";
  if (kind === "shown_from") return plan ? fullDay(shownOf(facts.state, plan.from)) : "";
  const until = commitment ? commitmentUntil(facts.commitments, commitment) : plan ? planUntil(facts, plan) : null;
  return until ? fullDay(until) : commitment || plan ? "Ongoing" : "";
}

function columnLabel(column: DataColumn, fields: readonly TableField[]): string {
  if ("computed" in column) return column.label ?? COMPUTED_LABEL[column.computed];
  if ("meta" in column) return column.label ?? "Added by";
  if ("when" in column) return column.label ?? WHEN_LABEL;
  const field = fields.find((f) => f.key === column.field);
  const label = column.label ?? field?.label ?? column.field;
  // An amount's column names its field's currency (`poc.html` v88 `Amount (${curOf().sym})`): "Amount (S$)".
  const own = field?.type === "currency" ? field.options?.currency : undefined;
  return typeof own === "string" ? label.replace(/\(RM\)$/, `(${currencyOf(own).symbol})`) : label;
}

const isNumeric = (field: TableField | undefined) => field?.type === "currency" || field?.type === "number";

/**
 * What a row sorts by: a yes or no as 1 or 0 (never ticked is no, isYes), a number, words; null for an empty value. The
 * rows route pages a table in this same order (src/lib/records.ts dataOrderSql), so a page loaded later never lands
 * among the rows already drawn.
 */
function sortValue(row: TableRowInput, by: string, field: TableField | undefined): string | number | null {
  if (by === "entry") return row.seq;
  const value = row.data[by];
  if (field?.type === "boolean") return isYes(value) ? 1 : 0;
  if (value == null || value === "") return null;
  return typeof value === "number" ? value : String(value);
}

export function tableModel(
  fields: readonly TableField[],
  data: TableData,
  rows: readonly TableRowInput[],
  facts: CommandFacts | null,
): TableModel {
  const fieldOf = (column: DataColumn) => ("field" in column ? fields.find((f) => f.key === column.field) : undefined);
  const notes = new Set((data.add?.fields ?? []).flatMap((f) => (f.lines ? [f.field] : [])));
  const columns = data.columns.map((column) => ({
    label: columnLabel(column, fields),
    right: isNumeric(fieldOf(column)),
    tick: fieldOf(column)?.type === "boolean",
  }));
  // An empty value sorts last whichever way, as the database's `nulls last` does: an undated to-do after the dated.
  const sorted = [...rows].sort((a, b) => {
    for (const { by, dir } of data.sort) {
      const field = fields.find((f) => f.key === by);
      const [x, y] = [sortValue(a, by, field), sortValue(b, by, field)];
      if (x === y) continue;
      if (x === null || y === null) return x === null ? 1 : -1;
      return (x < y ? -1 : 1) * (dir === "desc" ? -1 : 1);
    }
    return 0;
  });
  return {
    columns,
    rows: sorted.map((row) => {
      const cells = data.columns.map((column) => {
        if ("computed" in column) return computedCell(column.computed, row.id, facts);
        if ("meta" in column) return addedByWord(row.source);
        if ("when" in column) return whenCell(row.data[column.when.date], column.when.time ? row.data[column.when.time] : null);
        const field = fieldOf(column);
        // The column's `or` is the choice a row without a value has (a to-do from before priority is Normal); round 93
        // ("Normal priority has no label"): that choice is an empty cell, as no value is.
        const value = row.data[column.field];
        if (column.or && value === column.or) return "";
        const cell = field ? shownCell(field, value) : "";
        // A note (its form's field of several lines) in one cell is its plain words (round 97, notes/rich.ts).
        return notes.has(column.field) ? notePlain(cell) : cell;
      });
      const said = cells
        .map((cell, j) => (j === 0 ? cell : cell ? `${columns[j].label} ${cell}` : ""))
        .filter(Boolean)
        .join(", ");
      return { id: row.id, seq: row.seq, cells, said, app: row.source === "app" };
    }),
  };
}

/** Rows with `query` in any cell, whatever its case; all of them for an empty one. */
export function matchTableRows<T extends { cells: readonly string[] }>(rows: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...rows];
  return rows.filter((row) => row.cells.some((cell) => cell.toLowerCase().includes(q)));
}

/**
 * Column widths from every row, so a search never moves them. The first keeps 160 to `firstMax` (220; To-do's lists
 * 200, `poc.html` tdDataView), and its long words end in an ellipsis (the row opens in full).
 */
export function columnWidths(
  columns: readonly Pick<TableColumn, "label">[],
  rows: readonly { cells: readonly string[] }[],
  measure: (text: string, header: boolean) => number,
  firstMax = 220,
): number[] {
  return columns.map((column, j) => {
    const widest = rows.reduce((w, row) => Math.max(w, measure(row.cells[j] ?? "", false)), measure(column.label, true));
    const width = Math.ceil(widest + (j === 0 ? 28 : 30));
    return j === 0 ? Math.min(firstMax, Math.max(160, width)) : width;
  });
}
