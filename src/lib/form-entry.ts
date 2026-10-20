import type { Field } from "@/lib/db/schema";
import { APP_TZ } from "@/lib/format";
import { zonedInstant } from "@/lib/ingest/clock";

/**
 * What a typed web form (FormComponent) sends as a record's data. A date-and-time input holds a wall-clock time
 * ("2026-10-19T08:30", no seconds or zone), which the record schema's "date-time" refuses; it is the time in the app's
 * zone, sent as that instant, as an entry edited in place already does (EntryFields). A value that is not such a time
 * goes as typed, for the server's check to judge; everything else (a place from the location input included) is
 * unchanged.
 */
export function formEntryData(
  fields: readonly Pick<Field, "key" | "type">[],
  values: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const types = new Map(fields.map((f) => [f.key, f.type]));
  return Object.fromEntries(
    Object.entries(values).map(([k, v]) => [
      k,
      types.get(k) === "datetime" && typeof v === "string" && v !== "" ? (zonedInstant(APP_TZ, v) ?? v) : v,
    ]),
  );
}

/**
 * The values an entry posted to POST /api/records actually gives: only the collection's own fields, without the blanks
 * an HTML form sends for "not provided" ("" or null). A key that is not a field is dropped here, before the "is anything
 * filled in" check, since the record check drops it anyway; checking the raw keys let `{ zzz: 1 }` through as an entry
 * with every field blank.
 */
export function givenValues(fields: readonly Pick<Field, "key">[], data: Readonly<Record<string, unknown>> | null | undefined): Record<string, unknown> {
  const keys = new Set(fields.map((f) => f.key));
  return Object.fromEntries(Object.entries(data ?? {}).filter(([k, v]) => keys.has(k) && v !== "" && v != null));
}

/**
 * The rows a person sent to settle a held capture (POST /api/captures/[id] confirm), each as givenValues makes it (only
 * the table's own fields, blanks dropped), with the rows that give nothing left out. null when rows were sent but none
 * gives a value: confirmCapture refuses that as blank. Checking the raw rows let `[{ foo: "bar" }]` through, and the
 * record check then saved it as an entry with every field blank and marked the capture confirmed.
 */
export function editedRows(fields: readonly Pick<Field, "key">[], entries: readonly Readonly<Record<string, unknown>>[]): Record<string, unknown>[] | null {
  const rows = entries.map((e) => givenValues(fields, e)).filter((r) => Object.keys(r).length > 0);
  return entries.length > 0 && rows.length === 0 ? null : rows;
}
