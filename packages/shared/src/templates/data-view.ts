/**
 * How Data lists a table with a `data` config (docs/architecture/template-foundation.md "Data", `poc.html` tableModel): its
 * columns, order and cells, the words search looks through, and column widths. Pure, over a table's rows and, for its
 * computed columns, the money engine's facts. Apps with no `data` keep today's grid.
 */
import { commitmentUntil, fullDay, planUntil, rm2 } from "../money/draft";
import { shownOf } from "../money/calendar";
import type { CommandFacts } from "../money/commands";
import { dayWord } from "../money/ymd";
import type { TableData } from "./spec";

export type TableField = {
  key: string;
  label?: string;
  type: string;
  options: { unit?: string; choices?: readonly { value: string; label: string }[]; [k: string]: unknown };
};
export type TableRowInput = { id: string; seq: number; source: string; data: Record<string, unknown> };

export type TableColumn = { label: string; right: boolean };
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
    default:
      return String(value);
  }
}

/** A stored value as a drawer or a list shows it on its own, out of its column: an amount with its "RM ". */
export function shownValue(field: TableField, value: unknown): string {
  const shown = shownCell(field, value);
  return field.type === "currency" && shown ? shown.replace(/^(−?)/, "$1RM ") : shown;
}

const COMPUTED_LABEL = { on: "On", until: "Until", shown_from: "From" } as const;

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
  return column.label ?? fields.find((f) => f.key === column.field)?.label ?? column.field;
}

const isNumeric = (field: TableField | undefined) => field?.type === "currency" || field?.type === "number";

function sortValue(row: TableRowInput, by: string): string | number {
  if (by === "entry") return row.seq;
  const value = row.data[by];
  return typeof value === "number" ? value : String(value ?? "");
}

export function tableModel(
  fields: readonly TableField[],
  data: TableData,
  rows: readonly TableRowInput[],
  facts: CommandFacts | null,
): TableModel {
  const fieldOf = (column: DataColumn) => ("field" in column ? fields.find((f) => f.key === column.field) : undefined);
  const columns = data.columns.map((column) => ({
    label: columnLabel(column, fields),
    right: isNumeric(fieldOf(column)),
  }));
  const sorted = [...rows].sort((a, b) => {
    for (const { by, dir } of data.sort) {
      const [x, y] = [sortValue(a, by), sortValue(b, by)];
      if (x !== y) return (x < y ? -1 : 1) * (dir === "desc" ? -1 : 1);
    }
    return 0;
  });
  return {
    columns,
    rows: sorted.map((row) => {
      const cells = data.columns.map((column) => {
        if ("computed" in column) return computedCell(column.computed, row.id, facts);
        if ("meta" in column) return addedByWord(row.source);
        const field = fieldOf(column);
        return field ? shownCell(field, row.data[column.field]) : "";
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
 * Column widths from every row, so a search never moves them. The first keeps 160 to 220, and its long words end in an
 * ellipsis (the row opens in full).
 */
export function columnWidths(
  columns: readonly Pick<TableColumn, "label">[],
  rows: readonly { cells: readonly string[] }[],
  measure: (text: string, header: boolean) => number,
): number[] {
  return columns.map((column, j) => {
    const widest = rows.reduce((w, row) => Math.max(w, measure(row.cells[j] ?? "", false)), measure(column.label, true));
    const width = Math.ceil(widest + (j === 0 ? 28 : 30));
    return j === 0 ? Math.min(220, Math.max(160, width)) : width;
  });
}
