import assert from "node:assert/strict";
import { test } from "node:test";

import { Type } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

import { MAX_FIELD_NUMBER } from "../src/registry/fields";
import { lintComponent, type RuleCollection } from "../src/registry/rules";
import type { FieldLike } from "../src/domain/dto";
import {
  isBlankRecord,
  setValidators,
  validateComponentConfig,
  validateRecord,
  validators,
  type Validator,
} from "../src/registry/validate";
import { isDate, isDateTime, typeboxCoercing, typeboxStrict } from "../src/registry/validate-typebox";

const FIELDS: FieldLike[] = [
  { key: "amount", label: "Amount", type: "currency", options: {} },
  { key: "day", label: "Day", type: "date", options: {} },
  {
    key: "kind",
    label: "Kind",
    type: "select",
    options: {
      choices: [
        { value: "food", label: "Food" },
        { value: "travel", label: "Travel" },
      ],
    },
  },
];

test("the TypeBox validators are the defaults", () => {
  assert.equal(validators().strict, typeboxStrict);
  assert.equal(validators().coercing, typeboxCoercing);
});

test("date formats follow ajv-formats full mode, also through Value.Check", () => {
  assert.equal(isDate("2028-02-29"), true);
  assert.equal(isDate("2026-02-30"), false);
  assert.equal(isDateTime("2026-10-15T09:30:00+08:00"), true);
  assert.equal(isDateTime("2026-10-15T09:30:00"), false, "a date-time needs a time zone");
  assert.equal(Value.Check(Type.String({ format: "date" }), "2026-02-30"), false);
  assert.equal(Value.Check(Type.String({ format: "date-time" }), "2026-10-15 09:30:00Z"), true);
});

test("validateRecord coerces, blanks to null and drops unknown keys", () => {
  assert.deepEqual(validateRecord(FIELDS, { amount: "12.5", kind: "", ghost: 1 }), {
    ok: true,
    value: { amount: 12.5, day: null, kind: null },
  });
});

test("validateRecord reports every error as Ajv words it", () => {
  assert.deepEqual(validateRecord(FIELDS, { amount: -1, day: "2026-02-30", kind: "rent" }), {
    ok: false,
    errors: [
      "/amount must be >= 0",
      '/day must match format "date"',
      "/kind must be equal to one of the allowed values",
    ],
  });
});

test("validateRecord refuses a number or amount past a trillion, so totals stay finite", () => {
  const fields: FieldLike[] = [...FIELDS, { key: "qty", label: "Qty", type: "number", options: {} }];
  assert.deepEqual(validateRecord(fields, { amount: 1e308, qty: -1e13 }), {
    ok: false,
    errors: [`/amount must be <= ${MAX_FIELD_NUMBER}`, `/qty must be >= ${-MAX_FIELD_NUMBER}`],
  });
  assert.equal(validateRecord(fields, { amount: MAX_FIELD_NUMBER, qty: -MAX_FIELD_NUMBER }).ok, true);
});

test("a signed amount takes a negative only when the caller passes its key", () => {
  const fields: FieldLike[] = [...FIELDS, { key: "fee", label: "Fee", type: "currency", options: {} }];
  const given = { amount: -200, fee: -1 };
  assert.deepEqual(validateRecord(fields, given), { ok: false, errors: ["/amount must be >= 0", "/fee must be >= 0"] });
  assert.deepEqual(validateRecord(fields, given, typeboxCoercing, { signed: "amount" }), {
    ok: false,
    errors: ["/fee must be >= 0"],
  });
  assert.deepEqual(validateRecord(fields, { amount: "-200" }, typeboxCoercing, { signed: "amount" }), {
    ok: true,
    value: { amount: -200, day: null, kind: null, fee: null },
  });
  assert.deepEqual(validateRecord(fields, { amount: -1e13 }, typeboxCoercing, { signed: "amount" }), {
    ok: false,
    errors: [`/amount must be >= ${-MAX_FIELD_NUMBER}`],
  });
  assert.equal(validateRecord(fields, given, typeboxCoercing, { signed: null }).ok, false);
});

test("a signed key names only a currency column", () => {
  assert.deepEqual(validateRecord(FIELDS, { day: "2026-11-02" }, typeboxCoercing, { signed: "day" }).ok, true);
  assert.deepEqual(validateRecord(FIELDS, { amount: -1 }, typeboxCoercing, { signed: "missing" }), {
    ok: false,
    errors: ["/amount must be >= 0"],
  });
});

test("strict validation stops at the first error", () => {
  const r = validateComponentConfig("form", 1, { collection: "Bad", submitLabel: "x".repeat(41) });
  assert.deepEqual(r, { ok: false, errors: ['/collection must match pattern "^[a-z][a-z0-9_]*$"'] });
  assert.deepEqual(validateComponentConfig("form", 9, {}), { ok: false, errors: ["Unknown component form v9"] });
});

test("inside anyOf a wrong-typed literal reports the type and the const, as Ajv's composite rule does", () => {
  const schema = Type.Object({ k: Type.Union([Type.Literal("a"), Type.Literal("b")]) });
  const branch = ["/k must be string", "/k must be equal to constant"];
  assert.deepEqual(typeboxStrict.check(schema, { k: 1 }), {
    ok: false,
    errors: [...branch, ...branch, "/k must match a schema in anyOf"],
  });
  // outside anyOf the strict validator still stops at the type error
  assert.deepEqual(typeboxStrict.check({ type: "string", const: "a" }, 1), { ok: false, errors: ["/ must be string"] });
});

test("setValidators rebinds the seam, and the rules use it", () => {
  const before = validators();
  const calls: unknown[] = [];
  const spy: Validator = { check: (s, v) => (calls.push(v), typeboxStrict.check(s, v)) };
  setValidators({ strict: spy });
  try {
    const cols = new Map<string, RuleCollection>([["e", { key: "e", fields: [] }]]);
    assert.deepEqual(lintComponent({ type: "form", version: 1, config: { collection: "e", extra: 1 } }, cols, "c0"), [
      "c0.config/ must NOT have additional properties",
    ]);
    assert.equal(calls.length, 1);
  } finally {
    setValidators(before);
  }
});

test("isBlankRecord", () => {
  assert.equal(isBlankRecord({ a: null, b: "", c: undefined }), true);
  assert.equal(isBlankRecord({ a: 0 }), false);
});
