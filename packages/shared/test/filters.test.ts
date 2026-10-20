import assert from "node:assert/strict";
import { test } from "node:test";

import {
  type FilterCollection,
  filtersFor,
  MAX_PAGE_FILTERS,
  onlyFilters,
  pageFilterKey,
  pageFilterParams,
  parsePageFilters,
} from "../src/records/filters";

const choices = [
  { value: "food", label: "Food" },
  { value: "rent", label: "Rent" },
  { value: "a:b", label: "Odd" },
];
const cols: FilterCollection[] = [
  {
    id: "c1",
    key: "expenses",
    fields: [
      { key: "category", type: "select", options: { choices } },
      { key: "paid", type: "boolean", options: {} },
    ],
  },
  {
    id: "c2",
    key: "income",
    fields: [
      { key: "category", type: "select", options: { choices } },
      { key: "amount", type: "number", options: {} },
    ],
  },
];

test("a bare key applies to every collection; a qualified key to one", () => {
  assert.deepEqual(
    parsePageFilters("category:food", cols).map((f) => f.collectionId),
    ["c1", "c2"],
  );
  assert.deepEqual(parsePageFilters("income.category:rent", cols), [
    { collectionId: "c2", collection: "income", field: "category", kind: "select", values: ["rent"] },
  ]);
});

test("values after the first colon are kept; booleans and unknowns resolve or drop", () => {
  assert.deepEqual(parsePageFilters("expenses.category:a:b", cols)[0].values, ["a:b"]);
  assert.equal(parsePageFilters("paid:true", cols)[0].kind, "boolean");
  assert.deepEqual(
    parsePageFilters(["paid:maybe", "amount:3", "nope:food", "category:other", ":x", "Bad.category:food"], cols),
    [],
  );
  assert.deepEqual(parsePageFilters(undefined, cols), []);
});

test("the same field twice is one filter with both values, without duplicates", () => {
  const f = parsePageFilters(["expenses.category:food", "expenses.category:rent", "expenses.category:food"], cols);
  assert.equal(f.length, 1);
  assert.deepEqual(f[0].values, ["food", "rent"]);
  assert.deepEqual(pageFilterParams(f), ["expenses.category:food", "expenses.category:rent"]);
});

test("at most MAX_PAGE_FILTERS items are read", () => {
  const raw = [...Array(MAX_PAGE_FILTERS).fill("expenses.paid:true"), "expenses.category:food"];
  assert.deepEqual(
    parsePageFilters(raw, cols).map((f) => f.field),
    ["paid"],
  );
});

test("filtersFor and pageFilterKey only see one collection, in a stable order", () => {
  const f = parsePageFilters(["category:rent", "category:food", "paid:false"], cols);
  assert.deepEqual(
    filtersFor("c2", f).map((x) => x.field),
    ["category"],
  );
  assert.equal(pageFilterKey("c1", f), "category=food|rent&paid=false");
  assert.equal(pageFilterKey("c3", f), "");
});

test("onlyFilters: a figure's only as a filter on its own collection", () => {
  const [expenses] = cols;
  assert.deepEqual(onlyFilters(expenses, undefined), []);
  assert.deepEqual(onlyFilters(expenses, { field: "category", values: ["food"] }), [
    { collectionId: "c1", collection: "expenses", field: "category", kind: "select", values: ["food"] },
  ]);
  assert.deepEqual(onlyFilters(expenses, { field: "paid", values: ["true", "maybe"] }), [
    { collectionId: "c1", collection: "expenses", field: "paid", kind: "boolean", values: ["true"] },
  ]);
  assert.deepEqual(onlyFilters(expenses, { field: "nope", values: ["food"] }), [], "a field that is gone narrows nothing");
});
