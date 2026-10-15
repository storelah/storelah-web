import assert from "node:assert/strict";
import { test } from "node:test";

import { FIELD_TYPES, TEMPLATE_CATEGORIES } from "../src/domain/enums";
import { FIELD_TYPE_SHORT_LABELS, fieldOptionsSummary } from "../src/registry/fields";
import { TEMPLATE_CATEGORY_LABELS, categoryOptions } from "../src/templates/gallery";

test("every field type has a Structure label", () => {
  for (const t of FIELD_TYPES) assert.ok(FIELD_TYPE_SHORT_LABELS[t], t);
});

test("a column's options in a few words", () => {
  const choices = [
    { value: "home", label: "Home" },
    { value: "office", label: "Office" },
  ];
  assert.equal(fieldOptionsSummary({ type: "select", options: { choices } }), "Home, Office");
  assert.equal(fieldOptionsSummary({ type: "currency", options: { currency: "USD" } }), "USD");
  assert.equal(fieldOptionsSummary({ type: "currency", options: {} }), "MYR");
  assert.equal(fieldOptionsSummary({ type: "number", options: { unit: "kg" } }), "kg");
  assert.equal(fieldOptionsSummary({ type: "number", options: { unit: "" } }), null);
  assert.equal(fieldOptionsSummary({ type: "text", options: null }), null);
});

test("the publish form lists every category, in order, by name", () => {
  assert.deepEqual(
    categoryOptions.map((c) => c.value),
    [...TEMPLATE_CATEGORIES],
  );
  for (const c of categoryOptions) assert.equal(c.label, TEMPLATE_CATEGORY_LABELS[c.value]);
});
