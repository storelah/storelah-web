/**
 * The web "+ Add entry" form (src/components/renderer/FormComponent.tsx) sends what formEntryData makes of its inputs.
 * A date-and-time input's wall-clock value ("2026-10-19T08:30") failed POST /api/records' "date-time" check, so every
 * date-and-time column could only be left blank; it must arrive as the instant of that time in the app's zone.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { formEntryData } from "@/lib/form-entry";
import { validateRecord } from "@/lib/registry/validate";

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
