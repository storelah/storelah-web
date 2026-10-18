import type { Field } from "@/lib/db/schema";
import { APP_TZ } from "@/lib/format";
import { zonedInstant } from "@/lib/ingest/clock";

/**
 * What a typed web form (FormComponent) sends as a record's data. A date-and-time input holds a wall-clock time
 * ("2026-10-19T08:30", no seconds or zone), which the record schema's "date-time" refuses; it is the time in the app's
 * zone, sent as that instant, as an entry edited in place already does (EntryFields). A value that is not such a time
 * goes as typed, for the server's check to judge; everything else is unchanged.
 */
export function formEntryData(
  fields: readonly Pick<Field, "key" | "type">[],
  values: Readonly<Record<string, string | boolean>>,
): Record<string, string | boolean> {
  const types = new Map(fields.map((f) => [f.key, f.type]));
  return Object.fromEntries(
    Object.entries(values).map(([k, v]) => [
      k,
      types.get(k) === "datetime" && typeof v === "string" && v !== "" ? (zonedInstant(APP_TZ, v) ?? v) : v,
    ]),
  );
}
