/**
 * The web "+ Add entry" form (src/components/renderer/FormComponent.tsx) sends what formEntryData makes of its inputs.
 * A date-and-time input's wall-clock value ("2026-10-19T08:30") failed POST /api/records' "date-time" check, so every
 * date-and-time column could only be left blank; it must arrive as the instant of that time in the app's zone.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { editedRows, formEntryData, givenValues } from "@/lib/form-entry";
import { isBlankRecord, validateRecord } from "@/lib/registry/validate";

const FIELDS = [
  { key: "sold_at", type: "datetime", options: {}, required: false },
  { key: "day", type: "date", options: {}, required: false },
  { key: "item", type: "text", options: {}, required: false },
  { key: "price", type: "currency", options: {}, required: false },
  { key: "paid", type: "boolean", options: {}, required: false },
] as const;

test("a date and time from the form is that time in Malaysia, and the record check takes it", () => {
  const raw = { sold_at: "2026-10-19T08:30", item: "nasi lemak", price: "9.50", paid: true };
  assert.equal(validateRecord([...FIELDS], { ...raw }).ok, false); // what the form used to send
  const data = formEntryData(FIELDS, raw);
  assert.deepEqual(data, { sold_at: "2026-10-19T00:30:00.000Z", item: "nasi lemak", price: "9.50", paid: true });
  const v = validateRecord([...FIELDS], data);
  assert.equal(v.ok, true, v.ok ? "" : v.errors.join("; "));
});

test("only date-and-time values change; blanks and text that is not a time go as typed", () => {
  const raw = { sold_at: "", day: "2026-10-19", item: "2026-10-19T08:30" };
  assert.deepEqual(formEntryData(FIELDS, raw), raw);
  assert.deepEqual(formEntryData(FIELDS, { sold_at: "yesterday" }), { sold_at: "yesterday" });
});

// POST /api/records checked "is anything filled in" on the raw keys, then the record check dropped the unknown ones:
// { zzz: 1 } was saved as an entry with every field blank (bar a date that defaults to today).
test("an entry with only keys that are not fields gives nothing, so it is refused as blank", () => {
  assert.deepEqual(givenValues(FIELDS, { zzz: 1 }), {});
  assert.equal(isBlankRecord(givenValues(FIELDS, { zzz: 1, other: "x" })), true);
  assert.equal(isBlankRecord(givenValues(FIELDS, { item: "", price: null })), true);
  assert.equal(isBlankRecord(givenValues(FIELDS, undefined)), true);
  assert.deepEqual(givenValues(FIELDS, { zzz: 1, item: "nasi lemak", price: "", paid: false }), { item: "nasi lemak", paid: false });
});

// POST /api/captures/[id] confirm dropped blank rows on the raw keys, then the record check dropped the unknown ones:
// [{ foo: "bar" }] was saved as an entry with every field blank and the held capture was marked confirmed.
test("a confirm's rows count only the table's own values; rows sent that give none are refused (null)", () => {
  assert.equal(editedRows(FIELDS, [{ foo: "bar" }]), null);
  assert.equal(editedRows(FIELDS, [{ foo: "bar" }, { item: "", price: null }]), null);
  assert.equal(editedRows(FIELDS, [{}]), null);
  // None sent: the server builds the rows.
  assert.deepEqual(editedRows(FIELDS, []), []);
  // A row that gives nothing is left out beside one that does; unknown keys and blanks are dropped from it.
  assert.deepEqual(editedRows(FIELDS, [{ foo: "bar" }, { zzz: 1, item: "parking", price: "5", paid: false }]), [{ item: "parking", price: "5", paid: false }]);
  const [row] = editedRows(FIELDS, [{ foo: "bar", item: "parking" }]) ?? [];
  const v = validateRecord([...FIELDS], row);
  assert.equal(v.ok, true);
  assert.deepEqual(v.ok && v.value, { sold_at: null, day: null, item: "parking", price: null, paid: null });
});
