/**
 * What the web's Data table draws for one table: its columns and each row's cells. A table whose template gives it a
 * `data` config shows its columns in the app's own words (tableModel, as the phone's Data does: "Amount (RM)", When,
 * Added by, a locked table's computed On and Until); any other table shows every field as the web always has
 * (formatValue). Pure and client-safe.
 */
import { formatValue } from "@storelah/shared/format";
import { notePlain } from "@storelah/shared/notes/rich";
import { isNoteField } from "@storelah/shared/registry/fields";
import { tableModel, type TableField } from "@storelah/shared/templates/data-view";
import type { CommandFacts } from "@storelah/shared/money/commands";
import type { TableData } from "@storelah/shared/templates/spec";
import type { TableRow } from "@storelah/shared/records/component-data";
import type { ColumnSort } from "@/lib/data-query";

/** How a column's cells are drawn: words, a figure (right, tabular), a choice (a soft pill), or a yes or no (a tick). */
export type ColumnKind = "words" | "figure" | "choice" | "tick";

/** A column: its label, how it's drawn, and the field it orders by (null for one the database can't order). */
export type DataColumn = { label: string; kind: ColumnKind; sort: string | null };

/** What a column draws, from its field's type. */
function kindOf(field: TableField | undefined): ColumnKind {
  if (field?.type === "currency" || field?.type === "number") return "figure";
  if (field?.type === "select") return "choice";
  if (field?.type === "boolean") return "tick";
  return "words";
}

/** The fields a table without a `data` config shows: every one, as many as a table holds (fullTableConfig). */
const shownFields = (fields: readonly TableField[]) => fields.slice(0, 20);

export function dataColumns(fields: readonly TableField[], data: TableData | null): DataColumn[] {
  if (!data) return shownFields(fields).map((f) => ({ label: f.label ?? f.key, kind: kindOf(f), sort: f.type === "location" ? null : f.key }));
  const labels = tableModel(fields, { ...data, sort: [] }, [], null).columns;
  return data.columns.map((c, i) => {
    if ("field" in c) {
      const field = fields.find((f) => f.key === c.field);
      return { label: labels[i].label, kind: kindOf(field), sort: field && field.type !== "location" ? field.key : null };
    }
    // A When column orders by its day (and its time after it: columnOrder); Added by and a computed column by nothing.
    return { label: labels[i].label, kind: "words", sort: "when" in c ? c.when.date : null };
  });
}

/**
 * Each row's cells, in the rows' own order (the database's: the table's sort is left out of tableModel). `facts` (the
 * money engine's, for a locked table's computed columns) may be null elsewhere.
 */
export function dataCells(fields: readonly TableField[], data: TableData | null, rows: readonly TableRow[], facts: CommandFacts | null): string[][] {
  if (data) return tableModel(fields, { ...data, sort: [] }, rows, facts).rows.map((r) => r.cells);
  const shown = shownFields(fields);
  // A table's fields are the stored ones (a FieldLike's type); TableField only spells the type as a string.
  // A note is its plain words on the row's line (round 97): never its ** marks.
  const cell = (f: TableField, v: unknown) =>
    f.type === "boolean" ? (v === true ? "Yes" : "") : isNoteField(f) ? notePlain(typeof v === "string" ? v : "") : formatValue(v, f as Parameters<typeof formatValue>[1]);
  return rows.map((r) => shown.map((f) => cell(f, r.data[f.key])));
}

/** A column's first order when picked: figures and days biggest or newest first, words A to Z. */
export function firstDir(kind: ColumnKind, field: TableField | undefined): ColumnSort["dir"] {
  return kind === "figure" || field?.type === "date" || field?.type === "datetime" ? "desc" : "asc";
}
