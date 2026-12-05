/**
 * The TypeBox validators (packages/shared/src/registry/validate-typebox.ts, what the Expo app runs) against the web
 * app's two Ajv instances (src/lib/registry/validate.ts): every fixture must give the same `ok`, the same (coerced)
 * value and the same error strings, in both modes. It lives here because Ajv must never enter the shared package.
 */
import { test } from "node:test";
import { Type } from "@sinclair/typebox";
import assert from "node:assert/strict";
import { recordSchemaFor } from "@storelah/shared/registry/fields";
import { registryEntry } from "@storelah/shared/registry/components";
import * as seam from "@storelah/shared/registry/validate";
import { typeboxCoercing, typeboxStrict } from "@storelah/shared/registry/validate-typebox";
import { ajvCoercingValidator, ajvStrict } from "@/lib/registry/validate";

const FIELDS = [
  { key: "title", type: "text", options: {} },
  { key: "amount", type: "currency", options: {} },
  { key: "qty", type: "number", options: {} },
  { key: "day", type: "date", options: {} },
  { key: "at", type: "datetime", options: {} },
  { key: "done", type: "boolean", options: {} },
  { key: "kind", type: "select", options: { choices: [{ value: "food" }, { value: "travel" }] } },
  { key: "tag", type: "select", options: {} },
  { key: "place", type: "location", options: {} },
  // A clock field (round 93: To-do's time): 24-hour "HH:MM" only.
  { key: "time", type: "text", options: { clock: true } },
] as Parameters<typeof recordSchemaFor>[0];
const RECORD = recordSchemaFor(FIELDS);
/** The same record where `amount` is a signed amount (a table's signed_field_key, from a person or Claude). */
const SIGNED_RECORD = recordSchemaFor(FIELDS, { signed: "amount" });
/** The same record where `time` keeps what it held (a change that leaves it as stored: record-change.ts `kept`). */
const KEPT_RECORD = recordSchemaFor(FIELDS, { kept: ["time"] });

/** Records: run through validateRecord (blank and "" become null, then the coercing validator). */
const records: [string, Record<string, unknown>][] = [
  ["empty record", {}],
  ["every field type valid", { title: "Lunch", amount: 12.5, qty: -3, day: "2026-10-15", at: "2026-10-15T09:30:00+08:00", done: true, kind: "food", tag: "x" }],
  ["blank strings become null", { title: "", amount: "", kind: "" }],
  ["\"12.5\" coerces to a number", { amount: "12.5", qty: "7" }],
  ["number to text", { title: 42 }],
  ["boolean strings", { done: "false" }],
  ["not a number", { qty: "abc" }],
  ["negative currency", { amount: -1 }],
  ["amount past a trillion", { amount: 1e308 }],
  ["amount at a trillion", { amount: 1e12 }],
  ["number below minus a trillion", { qty: "-10000000000000" }],
  ["select outside the enum", { kind: "rent" }],
  ["select number coerced then enum", { kind: 5 }],
  ["Feb 30", { day: "2026-02-30" }],
  ["Feb 29 leap year", { day: "2028-02-29" }],
  ["Feb 29 non-leap", { day: "2027-02-29" }],
  ["date-time without zone", { at: "2026-10-15T09:30:00" }],
  ["date-time with Z and fraction", { at: "2026-10-15t09:30:00.123z" }],
  ["date as date-time", { at: "2026-10-15" }],
  ["bad hour", { at: "2026-10-15T25:00:00Z" }],
  ["text too long", { title: "x".repeat(2001) }],
  ["unknown keys dropped", { title: "a", ghost: 1, other: "b" }],
  ["several errors at once", { qty: "no", amount: -2, day: "15/10/2026", kind: "rent" }],
  ["object where a number goes", { qty: { n: 1 } }],
  ["a place typed as words", { place: "KLCC Park" }],
  ["a place with coordinates as strings", { place: { label: "Titiwangsa", lat: "3.1789", lng: "101.7036", accuracy: 12 } }],
  ["a place with extra keys", { place: { label: "Home", lat: 3.1, lng: 101.5, extra: true } }],
  ["a place out of range keeps its words", { place: { label: "Bad", lat: 99, lng: 0 } }],
  ["a number is not a place", { place: 42 }],
  ["a said place with the device's coordinates", { place: { label: "Titiwangsa", lat: 3.1789, lng: 101.7036, said: true } }],
  ["a clock time", { time: "06:08" }],
  ["the last minute of the day", { time: "23:59" }],
  ["minutes that can't be on a clock", { time: "06:86" }],
  ["an hour past 23", { time: "24:00" }],
  ["a one-digit hour", { time: "6:08" }],
  ["a time in words", { time: "6pm" }],
  ["a clock time beside other errors", { time: "06:86", qty: "no" }],
];

/** Records whose `time` the write keeps as stored: an older build's impossible time stays valid, other checks don't. */
const keptRecords: [string, Record<string, unknown>][] = [
  ["an older build's impossible time", { time: "06:86", title: "Send the car for repair" }],
  ["a kept time beside a bad value", { time: "06:86", qty: "no" }],
];

/** Records with `amount` signed: run through validateRecord's fourth argument. */
const signedRecords: [string, Record<string, unknown>][] = [
  ["a typed negative", { amount: -200 }],
  ["a negative as a string", { amount: "-12.5" }],
  ["a negative past a trillion", { amount: -1e13 }],
  ["a positive still taken", { amount: 300 }],
  ["a negative beside other errors", { amount: -2, qty: "no", kind: "rent" }],
];

const UNION_OBJECT = Type.Union([
  Type.Object({ a: Type.String(), b: Type.Number() }, { additionalProperties: false }),
  Type.Literal("x"),
]);
const UNION_STRING = Type.Union([Type.String({ maxLength: 2, pattern: "^[a-z]+$" }), Type.Number()]);

/** A custom@1 view whose hero alert compares `when.value` with `when.than`. */
const customWith = (when: unknown) => ({
  collection: "expenses",
  wide: false,
  look: { style: "hero", color: "blue", alert: { when, color: "red" } },
  queries: [{ name: "total", kind: "value", aggregate: "sum", field: "amount" }],
  blocks: [{ type: "text", text: "{total}" }],
});

const strictCases: [string, object, unknown][] = [
  ["record schema: first error only", RECORD, { qty: "1", amount: -2, kind: "rent" }],
  ["record schema: unknown key", { ...RECORD }, { ghost: 1 }],
  ["record schema: null values", RECORD, { title: null, kind: null }],
  ["record schema: not an object", RECORD, "text"],
  // anyOf of objects and of multi-keyword strings: inside a branch Ajv stops at the first failing keyword of a group.
  ["union of an object and a literal", UNION_OBJECT, { c: 1 }],
  ["union of a pattern string and a number", UNION_STRING, "ABCD"],
];

const configs: [string, string, unknown][] = [
  ["form valid", "form", { collection: "expenses", fields: ["title", "amount"], submitLabel: "Save" }],
  ["form missing collection", "form", { fields: ["title"] }],
  ["form bad key pattern", "form", { collection: "Expenses" }],
  ["form extra property", "form", { collection: "expenses", colour: "red" }],
  ["chart valid", "chart", { collection: "expenses", kind: "bar", x: { field: "day", bucket: "month" }, y: { aggregate: "sum", field: "amount" } }],
  ["chart bad literal", "chart", { collection: "expenses", kind: "donut", x: { field: "day", bucket: "month" }, y: { aggregate: "sum" } }],
  // A wrong-typed value against a Union of Literals: inside anyOf Ajv reports both "must be string" and
  // "must be equal to constant" for every branch, then "must match a schema in anyOf".
  ["chart kind a number", "chart", { collection: "expenses", kind: 3, x: { field: "day", bucket: "month" }, y: { aggregate: "count" } }],
  ["chart kind null", "chart", { collection: "expenses", kind: null, x: { field: "day", bucket: "month" }, y: { aggregate: "count" } }],
  ["table sort direction boolean", "table", { collection: "expenses", columns: ["title"], sort: { field: "title", direction: true } }],
  ["summary_card aggregate null", "summary_card", { collection: "expenses", aggregate: null }],
  ["summary_card card array", "summary_card", { collection: "expenses", aggregate: "sum", field: "amount", card: [1] }],
  ["chart nested missing", "chart", { collection: "expenses", kind: "bar", x: { field: "day" }, y: { aggregate: "count" } }],
  ["table empty columns", "table", { collection: "expenses", columns: [] }],
  ["table limit not integer", "table", { collection: "expenses", columns: ["title"], limit: 2.5 }],
  ["table string limit", "table", { collection: "expenses", columns: ["title"], limit: "5" }],
  ["custom alert valid", "custom", customWith({ value: { query: "total" }, op: "gt", than: { number: 100 } })],
  ["custom alert value bad key", "custom", customWith({ value: { query: "Bad" }, op: "gt", than: { number: 100 } })],
  ["custom alert than half a calc", "custom", customWith({ value: { query: "total" }, op: "gt", than: { op: "x", a: 1 } })],
];

const clone = <T>(v: T): T => structuredClone(v);

test("at least 40 fixtures", () => {
  assert.ok(records.length + signedRecords.length + keptRecords.length + strictCases.length + configs.length >= 40);
});

for (const [name, data] of records) {
  test(`record: ${name}`, () => {
    const ajv = seam.validateRecord(FIELDS, clone(data), ajvCoercingValidator);
    const tb = seam.validateRecord(FIELDS, clone(data), typeboxCoercing);
    assert.deepEqual(tb, ajv);
    // the same input through the strict pair (no coercion, the first error)
    const blanked = Object.fromEntries(FIELDS.map((f) => [f.key, data[f.key] === undefined || data[f.key] === "" ? null : data[f.key]]));
    assert.deepEqual(typeboxStrict.check(RECORD, clone({ ...data, ...blanked })), ajvStrict.check(RECORD, clone({ ...data, ...blanked })));
  });
}

for (const [name, data] of signedRecords) {
  test(`signed record: ${name}`, () => {
    const ajv = seam.validateRecord(FIELDS, clone(data), ajvCoercingValidator, { signed: "amount" });
    const tb = seam.validateRecord(FIELDS, clone(data), typeboxCoercing, { signed: "amount" });
    assert.deepEqual(tb, ajv);
    assert.deepEqual(typeboxStrict.check(SIGNED_RECORD, clone(data)), ajvStrict.check(SIGNED_RECORD, clone(data)));
  });
}

for (const [name, data] of keptRecords) {
  test(`kept record: ${name}`, () => {
    const ajv = seam.validateRecord(FIELDS, clone(data), ajvCoercingValidator, { kept: ["time"] });
    const tb = seam.validateRecord(FIELDS, clone(data), typeboxCoercing, { kept: ["time"] });
    assert.deepEqual(tb, ajv);
    assert.deepEqual(typeboxStrict.check(KEPT_RECORD, clone(data)), ajvStrict.check(KEPT_RECORD, clone(data)));
  });
}

test("a clock field takes only 00:00 to 23:59, and a kept value is held to nothing new", () => {
  for (const v of [seam.validateRecord(FIELDS, { time: "06:86" }, ajvCoercingValidator), seam.validateRecord(FIELDS, { time: "06:86" }, typeboxCoercing)])
    assert.deepEqual(v, { ok: false, errors: ['/time must match pattern "^([01]\\d|2[0-3]):[0-5]\\d$"'] });
  for (const time of ["00:00", "06:08", "23:59"]) assert.equal(seam.validateRecord(FIELDS, { time }, typeboxCoercing).ok, true, time);
  for (const time of ["24:00", "06:60", "6:08", "6pm"]) assert.equal(seam.validateRecord(FIELDS, { time }, typeboxCoercing).ok, false, time);
  assert.equal(seam.validateRecord(FIELDS, { time: "06:86" }, typeboxCoercing, { kept: ["time"] }).ok, true);
  // Kept or not, a text field without the option takes any words, as before.
  assert.equal(seam.validateRecord(FIELDS, { title: "06:86" }, typeboxCoercing).ok, true);
});

test("the web wrapper passes the signed key through", async () => {
  const web = await import("@/lib/registry/validate");
  assert.deepEqual(web.validateRecord(FIELDS as never, { amount: -200 }), { ok: false, errors: ["/amount must be >= 0"] });
  assert.equal(web.validateRecord(FIELDS as never, { amount: -200 }, { signed: "amount" }).ok, true);
});

for (const [name, schema, value] of strictCases) {
  test(`schema: ${name}`, () => {
    assert.deepEqual(typeboxStrict.check(schema, clone(value)), ajvStrict.check(schema, clone(value)));
    assert.deepEqual(typeboxCoercing.check(schema, clone(value)), ajvCoercingValidator.check(schema, clone(value)));
  });
}

for (const [name, type, config] of configs) {
  test(`config: ${name}`, () => {
    const schema = registryEntry(type, 1)!.schema;
    assert.deepEqual(seam.validateComponentConfig(type, 1, clone(config), typeboxStrict), seam.validateComponentConfig(type, 1, clone(config), ajvStrict));
    assert.deepEqual(typeboxCoercing.check(schema, clone(config)), ajvCoercingValidator.check(schema, clone(config)));
  });
}

test("the web module binds Ajv into the seam", () => {
  assert.equal(seam.validators().strict, ajvStrict);
  assert.equal(seam.validators().coercing, ajvCoercingValidator);
});
