/**
 * The web Data page's query in the URL (src/lib/data-query.ts): every key is checked against the table, and what doesn't
 * resolve is dropped; a query goes back to the same search params. And the columns that page draws
 * (src/components/app-data/model.ts): a template's in its words, any other table's every field, each ordered by the
 * field it shows or by nothing. No database.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { dataQueryParams, isNarrowed, parseDataQuery } from "@/lib/data-query";
import { dataCells, dataColumns, firstDir } from "@/components/app-data/model";
import type { TableData } from "@storelah/shared/templates/spec";

const spending = {
  id: "00000000-0000-4000-8000-000000000001",
  key: "expenses",
  dateFieldKey: "date",
  fields: [
    { key: "item", label: "Item", type: "text", options: {} },
    { key: "amount", label: "Amount", type: "currency", options: {} },
    { key: "category", label: "Category", type: "select", options: { choices: [{ value: "food", label: "Food" }, { value: "transport", label: "Transport" }] } },
    { key: "paid", label: "Paid", type: "boolean", options: {} },
    { key: "place", label: "Place", type: "location", options: {} },
    { key: "date", label: "Date", type: "date", options: {} },
  ],
} as const;
type Table = Parameters<typeof parseDataQuery>[1];
const table = spending as unknown as Table;

describe("the Data page's query", () => {
  test("keeps what resolves against the table", () => {
    const q = parseDataQuery({ q: "  nasi  ", f: ["category:food", "category:transport", "paid:true"], period: "this_month", sort: "amount:desc" }, table);
    assert.equal(q.q, "nasi");
    assert.deepEqual(
      q.filters.map((f) => [f.field, f.kind, f.values]),
      [
        ["category", "select", ["food", "transport"]],
        ["paid", "boolean", ["true"]],
      ],
    );
    assert.equal(q.period, "this_month");
    assert.deepEqual(q.sort, { field: "amount", dir: "desc" });
    assert.ok(isNarrowed(q));
  });

  test("drops what doesn't: an unknown field, a choice that isn't one, a period, a sort", () => {
    const q = parseDataQuery({ f: ["nope:1", "category:drinks", "item:nasi", "paid:maybe"], period: "last_year", sort: "nope:desc" }, table);
    assert.deepEqual(q.filters, []);
    assert.equal(q.period, null);
    assert.equal(q.sort, null);
    assert.ok(!isNarrowed(q));
    // A place has no order worth reading; a direction must be one of the two; SQL never sees the words.
    assert.equal(parseDataQuery({ sort: "place:asc" }, table).sort, null);
    assert.equal(parseDataQuery({ sort: "amount:sideways" }, table).sort, null);
    assert.equal(parseDataQuery({ sort: "amount; drop table records:asc" }, table).sort, null);
    // No date field, no period.
    assert.equal(parseDataQuery({ period: "this_year" }, { ...table, dateFieldKey: null }).period, null);
    // The search is capped.
    assert.equal(parseDataQuery({ q: "x".repeat(500) }, table).q.length, 100);
  });

  test("goes back to the same search params", () => {
    const q = parseDataQuery({ q: "nasi", f: ["category:food", "paid:false"], period: "last_30_days", sort: "date:asc" }, table);
    const params = dataQueryParams(q);
    assert.equal(params.toString(), "q=nasi&f=category%3Afood&f=paid%3Afalse&period=last_30_days&sort=date%3Aasc");
    assert.deepEqual(parseDataQuery({ q: params.get("q"), f: params.getAll("f"), period: params.get("period"), sort: params.get("sort") }, table), q);
    assert.equal(dataQueryParams(parseDataQuery({}, table)).toString(), "");
  });
});

describe("the Data page's columns", () => {
  const fields = spending.fields as unknown as Parameters<typeof dataColumns>[0];

  test("a table without a data config shows every field, each ordered by itself but a place", () => {
    assert.deepEqual(
      dataColumns(fields, null).map((c) => [c.label, c.kind, c.sort]),
      [
        ["Item", "words", "item"],
        ["Amount", "figure", "amount"],
        ["Category", "choice", "category"],
        ["Paid", "tick", "paid"],
        ["Place", "words", null],
        ["Date", "words", "date"],
      ],
    );
    const cells = dataCells(fields, null, [{ id: "a", seq: 1, source: "form", data: { item: "Nasi", amount: 8.5, category: "food", paid: true, date: "2026-11-14" } }], null);
    assert.equal(cells[0][2], "Food");
    assert.equal(cells[0][3], "Yes");
  });

  test("round 97: a note's cell is its plain words on one line, never its ** marks or bullets", () => {
    const fields = [{ key: "what", label: "What", type: "text", options: {} }, { key: "notes", label: "Notes", type: "text", options: {} }];
    const cells = dataCells(fields, null, [{ id: "a", seq: 1, source: "form", data: { what: "Plan the **offsite**", notes: "- Book the venue\n- Lunch for **12 people**" } }], null);
    assert.deepEqual(cells[0], ["Plan the **offsite**", "Book the venue · Lunch for 12 people"]);
  });

  test("a template's columns keep its words; When orders by its day, computed and Added by by nothing", () => {
    const data = {
      sort: [{ by: "date", dir: "desc" }],
      columns: [{ field: "item", label: "What" }, { field: "amount", label: "Amount (RM)" }, { when: { date: "date" } }, { meta: "added_by" }, { computed: "until", label: "Until" }],
    } as unknown as TableData;
    assert.deepEqual(
      dataColumns(fields, data).map((c) => [c.label, c.kind, c.sort]),
      [
        ["What", "words", "item"],
        ["Amount (RM)", "figure", "amount"],
        ["When", "words", "date"],
        ["Added by", "words", null],
        ["Until", "words", null],
      ],
    );
    // The rows stay in the database's order, whatever the template's own sort says.
    const rows = ["2026-11-01", "2026-11-09"].map((date, i) => ({ id: String(i), seq: i + 1, source: "form", data: { item: `R${i}`, amount: 1, date } }));
    assert.deepEqual(dataCells(fields, data, rows, null).map((c) => c[0]), ["R0", "R1"]);
  });

  test("a picked column starts biggest or newest first for figures and days, A to Z for words", () => {
    assert.equal(firstDir("figure", undefined), "desc");
    assert.equal(firstDir("words", { key: "date", type: "date", options: {} }), "desc");
    assert.equal(firstDir("choice", { key: "category", type: "select", options: {} }), "asc");
  });
});
