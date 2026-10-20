/**
 * The number check (src/lib/ingest/verify.ts): it flags a reading whose numbers the entry did not say, an amount said
 * as money that no row holds, and a row said once kept twice, and never changes a value. A flagged reading is asked for
 * once more and held when the second one is flagged too (checkedReading, with EXTRACT mocked).
 *
 * The tables are made up for the test: every rule must hold for any table.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Field, FieldOptions, FieldType } from "@/lib/db/schema";
import { parseValues, type ParseContext } from "@/lib/ingest/parse";
import { checkedReading, flagKinds, NUMBER_CHECK_NOTE, numberCheck, type NumberFlag } from "@/lib/ingest/verify";
import { CHECK_AMOUNTS, heldMissing } from "@/lib/held-reason";
import { captureLine } from "@/lib/ingest/capture-log";

const ctx: ParseContext = { today: "2026-10-06", now: "2026-10-06T12:00:00+08:00", timeZone: "Asia/Kuala_Lumpur", currency: "MYR", locale: "en-MY" };

let n = 0;
function field(key: string, label: string, type: FieldType, options: FieldOptions = {}): Field {
  return { id: `f${++n}`, tenantId: "t", collectionId: "c", key, label, type, required: false, options, description: "", position: n };
}
const SPEND = [field("item", "Item", "text"), field("amount", "Amount", "currency"), field("date", "Date", "date")];
const TILL = [field("item", "Item", "text"), field("qty", "Qty", "number"), field("price", "Price", "currency"), field("total", "Total", "currency")];
const SLEEP = [field("what", "What", "text"), field("days", "Days", "number")];
const WEIGHT = [field("food", "Food", "text"), field("kg", "Weight", "number", { unit: "kg" })];
const RUNS = [field("route", "Route", "text"), field("km", "Distance", "number", { unit: "km" })];
const JAR = [field("goal", "Goal", "text"), field("saved", "Saved", "currency")];

const check = (transcript: string, fields: Field[], rows: Record<string, unknown>[], c: ParseContext = ctx) => numberCheck(transcript, parseValues(transcript, c), fields, rows);
const kinds = (flags: NumberFlag[]) => flagKinds(flags);

describe("numberCheck flags", () => {
  test("two said numbers joined into one decimal", () => {
    const f = check("Twenty two ringgit coffee, five ringgit, and chicken rice, ten.", SPEND, [
      { item: "coffee", amount: 22.5, date: null },
      { item: "chicken rice", amount: 10, date: null },
    ]);
    assert.ok(f.some((x) => x.kind === "unsaid" && x.value === 22.5 && x.joined));
    assert.ok(f.some((x) => x.kind === "dropped" && x.value === 5));

    const g = check("It's almost fifty ringgit and ten ringgit coffee.", SPEND, [{ item: "coffee", amount: 50.1, date: null }]);
    assert.ok(g.some((x) => x.kind === "unsaid" && x.value === 50.1 && x.joined));

    const h = check("lunch 14 and a soda 2", SPEND, [{ item: "lunch", amount: 14.2, date: null }, { item: "soda", amount: 2, date: null }]);
    assert.ok(h.some((x) => x.kind === "unsaid" && x.value === 14.2 && x.joined));
  });

  test("a fraction the entry never said", () => {
    const f = check("lunch 14 and a soda 2", SPEND, [{ item: "lunch", amount: 14.5, date: null }, { item: "soda", amount: 2, date: null }]);
    assert.deepEqual(kinds(f), ["unsaid"]);
    assert.equal(f[0].value, 14.5);
  });

  test("an amount said as money that no row holds", () => {
    const t = "Fifty ringgit on petrol today. I also did servicing about one thousand two hundred and fifty ringgit for annual service of my car.";
    const f = check(t, SPEND, [{ item: "servicing", amount: 1250, date: "2026-10-06" }]);
    assert.deepEqual(f, [{ kind: "dropped", value: 50 }]);
    assert.deepEqual(check(t, SPEND, [{ item: "petrol", amount: 50, date: "2026-10-06" }, { item: "servicing", amount: 1250, date: "2026-10-06" }]), []);
  });

  test("a row said once kept twice", () => {
    const t = "Eighty nine cents and Nasi Lemak eighteen ringgit eighty nine cents and Nasi Lemak! God damn it, bruh!";
    const f = check(t, SPEND, [
      { item: "Nasi Lemak", amount: 0.89, date: null },
      { item: "Nasi Lemak", amount: 0.89, date: null },
      { item: "Nasi Lemak", amount: 18.89, date: null },
    ]);
    assert.ok(f.some((x) => x.kind === "duplicate"));
    assert.ok(check("coffee 5 ringgit", SPEND, [{ item: "coffee", amount: 5, date: null }, { item: "coffee", amount: 5, date: null }]).some((x) => x.kind === "duplicate"));
  });
});

describe("numberCheck leaves alone", () => {
  const clean = (transcript: string, fields: Field[], rows: Record<string, unknown>[], c?: ParseContext) => assert.deepEqual(check(transcript, fields, rows, c), [], transcript);

  test("unit conversions", () => {
    clean("away 2 weeks", SLEEP, [{ what: "away", days: 14 }]);
    clean("5 lbs of rice", WEIGHT, [{ food: "rice", kg: 2.27 }]);
    clean("ran 5 miles along the river", RUNS, [{ route: "river", km: 8.05 }]);
    clean("ran 1 hour 30", [field("run", "Run", "text"), field("hours", "Hours", "number")], [{ run: "run", hours: 1.5 }]);
  });

  test("worked out from what was said", () => {
    clean("salary 5000 minus 500", SPEND, [{ item: "salary", amount: 4500, date: null }]);
    clean("lunch RM 12 and tip 10 percent", SPEND, [{ item: "lunch", amount: 13.2, date: null }]);
    clean("3 kopi at 2 ringgit", TILL, [{ item: "kopi", qty: 3, price: 2, total: 6 }]);
    clean("paid 50 ringgit for lunch, change 3 ringgit", SPEND, [{ item: "lunch", amount: 47, date: null }]);
    clean("a coffee 5 ringgit", TILL, [{ item: "coffee", qty: 1, price: 5, total: 5 }]);
  });

  test("N each for k things, and a count said", () => {
    clean("kopi and teh 3 ringgit each", SPEND, [{ item: "kopi", amount: 3, date: null }, { item: "teh", amount: 3, date: null }]);
    clean("2 coffees 5 ringgit each", SPEND, [{ item: "coffees", amount: 5, date: null }, { item: "coffees", amount: 5, date: null }]);
    clean("two coffees, 5 ringgit", SPEND, [{ item: "coffee", amount: 5, date: null }, { item: "coffee", amount: 5, date: null }]);
    clean("lunch 14 and a soda 2", SPEND, [{ item: "lunch", amount: 14, date: null }, { item: "soda", amount: 2, date: null }]);
    clean("It's almost fifty ringgit and ten ringgit coffee.", SPEND, [{ item: "", amount: 50, date: null }, { item: "coffee", amount: 10, date: null }]);
    clean("coffee 5 ringgit and cake 10 ringgit", SPEND, [{ item: "coffee", amount: 5, date: null }, { item: "cake", amount: 10, date: null }]);
  });

  test("prices said in words", () => {
    clean("coffee two fifty", SPEND, [{ item: "coffee", amount: 2.5, date: null }]);
    clean("teh dua ringgit setengah", SPEND, [{ item: "teh", amount: 2.5, date: null }]);
  });

  test("minor units", () => {
    clean("candy 50 pence", SPEND, [{ item: "candy", amount: 0.5, date: null }], { ...ctx, currency: "GBP", locale: "en-GB" });
    clean("gum 75 cents", SPEND, [{ item: "gum", amount: 0.75, date: null }], { ...ctx, currency: "USD", locale: "en-US" });
    clean("kuih 80 sen", SPEND, [{ item: "kuih", amount: 0.8, date: null }]);
  });

  test("an amount put into a jar", () => {
    clean("put fifty into the bicycle fund", JAR, [{ goal: "bicycle", saved: 50 }]);
  });

  test("a number not converted for money: fifty ringgit is never 0.5", () => {
    assert.deepEqual(kinds(check("lunch fifty ringgit", SPEND, [{ item: "lunch", amount: 0.5, date: null }])), ["unsaid"]);
  });
});

describe("checkedReading (EXTRACT mocked)", () => {
  const t = "Twenty two ringgit coffee, five ringgit, and chicken rice, ten.";
  const parsed = parseValues(t, ctx);
  const verify = (rows: Record<string, unknown>[]) => numberCheck(t, parsed, SPEND, rows);
  const wrong = () => [{ item: "coffee", amount: 22.5, date: null }, { item: "chicken rice", amount: 10, date: null }];
  const right = () => [{ item: "coffee", amount: 22, date: null }, { item: "", amount: 5, date: null }, { item: "chicken rice", amount: 10, date: null }];

  test("a clean reading is not asked again", async () => {
    let calls = 0;
    const out = await checkedReading(verify, right(), async () => (calls++, wrong()));
    assert.equal(calls, 0);
    assert.equal(out.record, null);
    assert.deepEqual(out.rows, right());
  });

  test("a flagged reading is asked once; a right second reading is used", async () => {
    let calls = 0;
    const out = await checkedReading(verify, wrong(), async () => (calls++, right()));
    assert.equal(calls, 1);
    assert.deepEqual(out.rows, right());
    assert.deepEqual(out.record, { kinds: ["unsaid", "dropped"], held: false });
  });

  test("still flagged: held, the model's values kept as they were", async () => {
    let calls = 0;
    const out = await checkedReading(verify, wrong(), async () => (calls++, wrong()));
    assert.equal(calls, 1);
    assert.deepEqual(out.rows, wrong());
    assert.equal(out.record?.held, true);
    assert.deepEqual(out.record?.still, ["unsaid", "dropped"]);
  });

  test("the second call failing holds the first reading unchanged", async () => {
    const out = await checkedReading(verify, wrong(), async () => null);
    assert.deepEqual(out.rows, wrong());
    assert.equal(out.record?.held, true);
  });

  test("the note is generic: no number or word of any entry", () => {
    assert.doesNotMatch(NUMBER_CHECK_NOTE, /\d/);
  });

  test("a held entry asks to check the amounts, and logs a fixed code", () => {
    const decision = { numberCheck: { kinds: ["unsaid"], held: true, still: ["unsaid"] } };
    const m = heldMissing({ decision, collectionId: "c", entries: wrong() }, SPEND);
    assert.deepEqual(m, { keys: ["amount"], question: CHECK_AMOUNTS });
    const line = captureLine(
      { tenantId: "t", kind: "voice", stage: null, timings: {}, ms: 1 },
      { id: "cap-1", kind: "voice", status: "needs_confirmation", error: CHECK_AMOUNTS, decision },
    );
    assert.deepEqual([line.held, line.reason, line.numberCheck], ["numbers", "numbers", "unsaid"]);
    // Not held (fixed on the second reading): no question.
    assert.equal(heldMissing({ decision: { numberCheck: { kinds: ["unsaid"], held: false } }, collectionId: "c" }, SPEND), null);
  });
});
