import assert from "node:assert/strict";
import { test } from "node:test";

import type { FieldLike } from "../src/domain/dto";
import { MAX_FIELD_TEXT } from "../src/registry/fields";
import { ENTRY_INVALID, entryErrorText, fieldErrors, hintFor } from "../src/registry/record-errors";
import { typeboxCoercing, validateRecord } from "../src/registry/validate";

const FIELDS: FieldLike[] = [
  { key: "item", label: "Item", type: "text", options: {} },
  { key: "amount", label: "Amount", type: "currency", options: {} },
  { key: "date", label: "Date", type: "date", options: {} },
  { key: "category", label: "Category", type: "select", options: { choices: [{ value: "food", label: "Food" }] } },
];

const errorsOf = (data: Record<string, unknown>) => {
  const v = validateRecord(FIELDS, data, typeboxCoercing);
  assert.equal(v.ok, false);
  return v.ok ? [] : v.errors;
};

test("entryErrorText names the column and how to fix it, never the validator's words", () => {
  // What '+ Add entry' used to show: "/amount must be >= 0", "/item must NOT have more than 2000 characters".
  assert.equal(
    entryErrorText(FIELDS, errorsOf({ item: "Refund from shop", amount: -5 })),
    "Amount: Enter an amount of 0 or more.",
  );
  assert.equal(
    entryErrorText(FIELDS, errorsOf({ item: "x".repeat(MAX_FIELD_TEXT + 100) })),
    "Item: Keep it under 2,000 characters.",
  );
  const text = entryErrorText(FIELDS, errorsOf({ category: "snacks", date: "2026-02-30", amount: "lots" }));
  assert.equal(
    text,
    "Amount: Enter an amount of 0 or more. Date: Enter a date as YYYY-MM-DD. Category: Choose one of the options.",
  );
  assert.doesNotMatch(text, /\/|must/);
});

test("entryErrorText keeps the server's own sentences, numbers capture rows and hides unknown validator words", () => {
  assert.equal(entryErrorText(FIELDS, ["This table is full (5,000 entries)."]), "This table is full (5,000 entries).");
  assert.equal(entryErrorText(FIELDS, ["row 2: /amount must be >= 0"]), "Row 2, Amount: Enter an amount of 0 or more.");
  assert.equal(
    entryErrorText(FIELDS, ["/ghost must be string", "/ must NOT have additional properties"]),
    ENTRY_INVALID,
  );
  assert.equal(entryErrorText(FIELDS, []), ENTRY_INVALID);
});

test("fieldErrors puts one hint on each field and the rest on the entry", () => {
  assert.deepEqual(
    fieldErrors(FIELDS, ["/amount must be number,null", "/amount must be >= 0", "Fill in at least one field."]),
    {
      fields: { amount: hintFor({ type: "currency" }) },
      message: "Fill in at least one field.",
    },
  );
});

test("a clock field's time is said as its pattern takes it (round 93), never as text too long", () => {
  const todo: FieldLike[] = [
    { key: "what", label: "What", type: "text", options: {} },
    { key: "time", label: "Time", type: "text", options: { clock: true } },
  ];
  const v = validateRecord(todo, { what: "Send the car for repair", time: "06:86" }, typeboxCoercing);
  assert.equal(v.ok, false);
  const errors = v.ok ? [] : v.errors;
  assert.deepEqual(fieldErrors(todo, errors), {
    fields: { time: "Enter a time as HH:MM, from 00:00 to 23:59." },
    message: null,
  });
  assert.equal(entryErrorText(todo, errors), "Time: Enter a time as HH:MM, from 00:00 to 23:59.");
  // A form's field row may carry its options as anything (null on the wire): a plain text field keeps its words.
  assert.equal(
    hintFor({ type: "text", options: null }),
    `Keep it under ${MAX_FIELD_TEXT.toLocaleString("en")} characters.`,
  );
});
