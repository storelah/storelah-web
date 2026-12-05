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
import { digitRuns, parseValues, type ParseContext } from "@/lib/ingest/parse";
import { checkedReading, flagKinds, NUMBER_CHECK_NOTE, numberCheck, numberCheckNote, type NumberFlag } from "@/lib/ingest/verify";
import { clauseDirection, type MoneyDirection } from "@/lib/ingest/direction";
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
const ROOMS = [field("guest", "Guest", "text"), field("room", "Room", "number")];

const check = (transcript: string, fields: Field[], rows: Record<string, unknown>[], c: ParseContext = ctx, way: MoneyDirection | null = null) =>
  numberCheck(transcript, parseValues(transcript, c), fields, rows, way);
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

  test("a run of single digits is the one number EXTRACT writes for it, never a flag", () => {
    // Founder, 5 Dec: "three four eight" is 348. Three digits or more, or led by a zero, in words or digits, English or
    // Malay; a code keeps its leading zero in text, a number field holds the number ("zero one two five" = 125).
    const runs = (t: string) => digitRuns(t, parseValues(t, ctx)).map((r) => r.value);
    assert.deepEqual(runs("room three four eight"), [348]);
    assert.deepEqual(runs("code zero one two five"), [125]);
    assert.deepEqual(runs("zero one"), [1]);
    assert.deepEqual(runs("oh five"), [5]);
    assert.deepEqual(runs("pin one two three four and nine nine nine"), [1234, 999]);
    assert.deepEqual(runs("bilik satu dua tiga"), [123]);
    assert.deepEqual(runs("room 3 4 8"), [348]);
    assert.deepEqual(digitRuns("room three four eight", { candidates: [] })[0].span, [5, 21]);

    assert.deepEqual(check("Ali room three four eight", ROOMS, [{ guest: "Ali", room: 348 }]), []);
    assert.deepEqual(check("Ali code zero one two five", ROOMS, [{ guest: "Ali", room: 125 }]), []);
    assert.deepEqual(check("lunch three four eight ringgit", SPEND, [{ item: "lunch", amount: 348, date: null }]), []);
    // Any other number is still checked.
    assert.deepEqual(kinds(check("Ali room three four eight", ROOMS, [{ guest: "Ali", room: 350 }])), ["unsaid"]);
  });

  test("two digits alone, digits with a hyphen and a time are no run: a joined reading is flagged, as before", () => {
    // In Malaysian English and Malay "two three" is two or three; a hyphen says a range; "at seven" is a time.
    const runs = (t: string) => digitRuns(t, parseValues(t, ctx)).map((r) => r.value);
    for (const t of ["parking five six ringgit", "spent two three ringgit", "beli dua tiga epal", "2-3 apples", "dua-tiga hari", "one-two-three", "five seven", "gym at three thirty", "one apple two pears", "three, four", "paid the constructor 500"])
      assert.deepEqual(runs(t), [], t);
    assert.ok(!runs("meeting at seven oh five").includes(705));

    assert.deepEqual(kinds(check("parking five six ringgit", SPEND, [{ item: "parking", amount: 56, date: null }])), ["unsaid"]);
    assert.deepEqual(kinds(check("spent two three ringgit", SPEND, [{ item: null, amount: 23, date: null }])), ["unsaid"]);
    assert.deepEqual(kinds(check("lunch 2-3 ringgit", SPEND, [{ item: "lunch", amount: 23, date: null }])), ["unsaid"]);
    assert.deepEqual(kinds(check("Ali room five seven", ROOMS, [{ guest: "Ali", room: 57 }])), ["unsaid"]);
    assert.deepEqual(kinds(check("Ali meeting at seven oh five", ROOMS, [{ guest: "Ali", room: 705 }])), ["unsaid"]);
    // Read apart, each number is said.
    assert.deepEqual(check("parking five six ringgit", SPEND, [{ item: "parking", amount: 6, date: null }]), []);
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

describe("numberCheck: identical rows expected only for a share word", () => {
  const row = (item: string, amount: number) => ({ item, amount, date: null });
  test("one of a thing or how often is no share: two identical rows are a duplicate", () => {
    for (const [t, item, amount] of [
      ["beli sebotol air 2 ringgit", "air", 2],
      ["beli sebuah buku 30 ringgit", "buku", 30],
      ["beli seekor ayam 15 ringgit", "ayam", 15],
      ["sepinggan nasi goreng 8 ringgit", "nasi goreng", 8],
      ["netflix 55 ringgit monthly", "netflix", 55],
      ["coffee 5 ringgit daily", "coffee", 5],
      ["parking 3 ringgit sejam", "parking", 3],
      ["tiap hari kopi 3 ringgit", "kopi", 3],
      ["gym 150 ringgit every month", "gym", 150],
    ] as const) {
      assert.ok(check(t, SPEND, [row(item, amount), row(item, amount)]).some((x) => x.kind === "duplicate"), t);
    }
  });
  test("each, both, setiap orang, masing-masing, sorang, satu satu: identical rows are expected", () => {
    for (const t of ["2 coffees 5 ringgit each", "both 12 ringgit nasi lemak", "setiap orang 10 ringgit makan", "makan 15 ringgit masing-masing", "tiket 15 ringgit sorang", "kopi 3 ringgit satu satu"]) {
      assert.ok(!check(t, SPEND, [row("x", 5), row("x", 5)]).some((x) => x.kind === "duplicate"), t);
    }
  });
});

describe("numberCheck leaves alone", () => {
  const clean = (transcript: string, fields: Field[], rows: Record<string, unknown>[], c?: ParseContext, way?: MoneyDirection) =>
    assert.deepEqual(check(transcript, fields, rows, c, way), [], transcript);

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

  test("an amount said of money going the other way than the table's", () => {
    clean("income 1,500, spent 30 ringgit on rice", SPEND, [{ item: "rice", amount: 30, date: null }], ctx, "out");
    clean("income 1500 ringgit, spent 30 ringgit on rice", SPEND, [{ item: "rice", amount: 30, date: null }], ctx, "out");
    clean("dapat gaji RM3000, belanja RM20 makan", SPEND, [{ item: "makan", amount: 20, date: null }], ctx, "out");
    clean("Ali owes me 50 ringgit, lunch 12 ringgit", SPEND, [{ item: "lunch", amount: 12, date: null }], ctx, "out");
    clean("sold kuih 40 ringgit, paid 15 ringgit for flour", SPEND, [{ item: "kuih", amount: 40, date: null }], ctx, "in");
    clean("client paid 800 ringgit, bayar RM50 parking", SPEND, [{ item: "client", amount: 800, date: null }], ctx, "in");
  });

  test("an amount whose clause names a context relation", () => {
    clean("bought shoes 120 ringgit, discount 20 ringgit", SPEND, [{ item: "shoes", amount: 120, date: null }]);
    clean("groceries 80 ringgit, budget 300 ringgit this month", SPEND, [{ item: "groceries", amount: 80, date: null }]);
    clean("lunch 15 ringgit, balance 200 ringgit in the account", SPEND, [{ item: "lunch", amount: 15, date: null }]);
    clean("got a refund of 30 ringgit and bought a cap 25 ringgit", SPEND, [{ item: "cap", amount: 25, date: null }]);
    clean("beli baju RM60, baki RM140", SPEND, [{ item: "baju", amount: 60, date: null }]);
  });

  test("an amount put into a jar", () => {
    clean("put fifty into the bicycle fund", JAR, [{ goal: "bicycle", saved: 50 }]);
  });

  test("a number not converted for money: fifty ringgit is never 0.5", () => {
    assert.deepEqual(kinds(check("lunch fifty ringgit", SPEND, [{ item: "lunch", amount: 0.5, date: null }])), ["unsaid"]);
  });

  test("money going the table's own way, or no way said, is still dropped", () => {
    assert.deepEqual(check("spent 30 ringgit on rice, paid 12 ringgit for parking", SPEND, [{ item: "rice", amount: 30, date: null }], ctx, "out"), [{ kind: "dropped", value: 12 }]);
    assert.deepEqual(check("sold 3 cakes 30 ringgit, received 12 ringgit tip", SPEND, [{ item: "cakes", amount: 30, date: null }], ctx, "in"), [{ kind: "dropped", value: 12 }]);
    // The direction only matters when the table has one.
    assert.deepEqual(check("income 1500 ringgit, spent 30 ringgit on rice", SPEND, [{ item: "rice", amount: 30, date: null }]), [{ kind: "dropped", value: 1500 }]);
  });

  test("numbers said with a scale word or as one of a unit are said", () => {
    const ASSETS = [field("asset", "Asset", "text"), field("value", "Value", "currency")];
    const YOGA = [field("activity", "Activity", "text"), field("mins", "Minutes", "number", { unit: "minutes" })];
    const HOURS = [field("activity", "Activity", "text"), field("hours", "Hours", "number", { unit: "hours" })];
    clean("house two million ringgit", ASSETS, [{ asset: "house", value: 2000000 }]);
    clean("house 2 million ringgit", ASSETS, [{ asset: "house", value: 2000000 }]);
    clean("car 1.2 juta", ASSETS, [{ asset: "car", value: 1200000 }]);
    clean("kereta RM1.2 juta", ASSETS, [{ asset: "kereta", value: 1200000 }]);
    clean("tanah 3 bilion", ASSETS, [{ asset: "tanah", value: 3000000000 }]);
    clean("yoga an hour", YOGA, [{ activity: "yoga", mins: 60 }]);
    clean("yoga an hour and a half", YOGA, [{ activity: "yoga", mins: 90 }]);
    clean("yoga an hour and a half", HOURS, [{ activity: "yoga", hours: 1.5 }]);
    clean("yoga satu jam setengah", YOGA, [{ activity: "yoga", mins: 90 }]);
    clean("rent 1.5k", ASSETS, [{ asset: "rent", value: 1500 }]);
    // A fraction said before its scale word: the whole phrase is read, nothing left unread to flag or to excuse.
    const before: [string, number][] = [
      ["rumah dua setengah juta", 2500000], ["house two and a half million", 2500000], ["house 2 and a half million", 2500000],
      ["kereta dua setengah ribu", 2500], ["sofa one and a half thousand", 1500], ["sofa satu setengah ribu", 1500],
      ["sofa setengah juta", 500000], ["rumah tiga suku juta", 750000],
    ];
    for (const [text, value] of before) {
      clean(text, ASSETS, [{ asset: text.split(" ")[0], value }]);
      assert.deepEqual(kinds(check(text, ASSETS, [{ asset: text.split(" ")[0], value: value === 750000 ? 3 : 2.5 }])), ["unsaid"], text);
    }
    // A unit said with "a" the parser has no unit for: the value may be that one, so it is not flagged.
    clean("away a week", SLEEP, [{ what: "away", days: 7 }]);
    // Still flagged: a value no said number makes, with no scale word or such unit in the entry.
    assert.deepEqual(kinds(check("yoga 45 minutes", YOGA, [{ activity: "yoga", mins: 50 }])), ["unsaid"]);
  });

  test("a period, a name or an unread phrase never turns the check off: each value is still checked", () => {
    const TILL2 = [field("item", "Item", "text"), field("qty", "Qty", "number"), field("price", "Price", "currency")];
    const unsaid = (t: string, fields: Field[], rows: Record<string, unknown>[]) => assert.deepEqual(kinds(check(t, fields, rows)), ["unsaid"], t);
    unsaid("netflix 45 a month", SPEND, [{ item: "netflix", amount: 54, date: null }]);
    unsaid("paid rent 1800 a year", SPEND, [{ item: "rent", amount: 1080, date: null }]);
    unsaid("coffee 12 one day", SPEND, [{ item: "coffee", amount: 21, date: null }]);
    unsaid("Spotify 17 a month and Netflix 45 a month", SPEND, [{ item: "Spotify and Netflix", amount: 71, date: null }]);
    unsaid("Thousand Island dressing 9", SPEND, [{ item: "Thousand Island dressing", amount: 90, date: null }]);
    unsaid("3 apples 2 each, had a day off", TILL2, [{ item: "apples", qty: 3, price: 20 }]);
    // An unread phrase adds its own value only: "2 hundred" is 200, never any other number.
    const ASSETS = [field("asset", "Asset", "text"), field("value", "Value", "currency")];
    clean("bike 2 hundred", ASSETS, [{ asset: "bike", value: 200 }]);
    unsaid("bike 2 hundred", ASSETS, [{ asset: "bike", value: 300 }]);
    // "a week" is one week only for a field counting days or weeks; elsewhere it says no number.
    unsaid("gym a week 30", SPEND, [{ item: "gym", amount: 210, date: null }]);
  });

  test("money coming in beside spending, in a table of spending, is not dropped", () => {
    const way = (t: string, rows: Record<string, unknown>[]) => assert.deepEqual(check(t, SPEND, rows, ctx, "out"), [], t);
    way("got paid 1500 ringgit today and spent 30 ringgit on lunch", [{ item: "lunch", amount: 30, date: null }]);
    way("Ali gave me 50 ringgit, spent 20 on petrol", [{ item: "petrol", amount: 20, date: null }]);
    way("Ali gave me 50 ringgit, spent 20 ringgit on petrol", [{ item: "petrol", amount: 20, date: null }]);
    way("sold my bike for 300 ringgit, bought a helmet 80 ringgit", [{ item: "helmet", amount: 80, date: null }]);
    way("dapat RM50 dari mak, beli nasi RM8", [{ item: "nasi", amount: 8, date: null }]);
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

  test("the second reading is told the flagged values, a line per kind", async () => {
    let told: NumberFlag[] = [];
    await checkedReading(verify, wrong(), async (flags) => ((told = flags), right()));
    const note = numberCheckNote(told);
    assert.ok(note.startsWith(NUMBER_CHECK_NOTE));
    assert.match(note, /These numbers join two separate said numbers into one decimal: 22\.5\./);
    assert.match(note, /These amounts said with a currency are in no row: 22, 5\./);
    assert.equal(numberCheckNote([{ kind: "unsaid", field: "amount", value: 14.5 }]), `${NUMBER_CHECK_NOTE}\nThese numbers were not said: 14.5.`);
    // Only values said or returned: none of the entry's words.
    assert.doesNotMatch(note, /coffee|chicken|rice/i);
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

  test("an older entry held because EXTRACT failed on its numbers (decision.extractFailed) asks to check the amounts too", () => {
    const m = heldMissing({ decision: { extractFailed: true, extractPath: "fast-fallback" }, collectionId: "c", entries: right() }, SPEND);
    assert.deepEqual(m, { keys: ["amount"], question: CHECK_AMOUNTS });
    // Held under a suggestion (not sure where it goes): that is a place question, not this one.
    assert.equal(heldMissing({ decision: { extractFailed: true, suggestions: [{ collectionId: "c", appName: "M", label: "S", probability: 0.4 }] }, collectionId: "c" }, SPEND), null);
  });
});

describe("clauseDirection", () => {
  test("receiving and spending words, English and Malay", () => {
    for (const c of ["income 1500 ringgit", "received 200 from Jo", "salary 4000", "gaji RM3000", "Ali owes me 50", "dapat gaji 2000"]) assert.equal(clauseDirection(c), "in", c);
    for (const c of ["spent 30 ringgit on rice", "paid 12 for parking", "bayar RM50 parking", "beli baju RM60", "I owe Jo 20"]) assert.equal(clauseDirection(c), "out", c);
    for (const c of ["coffee 5 ringgit", "terima kasih, kopi 3", "she paid me 40 and I paid 10"]) assert.equal(clauseDirection(c), null, c);
  });

  test("got paid is money coming in, and so are gifts, sales, cashback and refunds with no receiving word", () => {
    for (const c of ["got paid 1500 ringgit today", "get paid 2000 on Friday", "being paid 300 for the job", "Ali gave me 50 ringgit", "sold my old phone for 200", "5 ringgit cashback", "refund of 30 ringgit", "terima RM100", "dapat 50", "jual kek RM30"]) assert.equal(clauseDirection(c), "in", c);
    for (const c of ["paid 12 for parking", "I paid the bill 80", "spent 20 on petrol"]) assert.equal(clauseDirection(c), "out", c);
  });

  test("dapat, sold and gave me are money coming in only with money after them", () => {
    for (const c of ["Ali gave me 50 ringgit", "send me RM20", "sold my bike for 300 ringgit", "sold for 50", "jual kek dengan RM20", "dapat RM50", "dapat gaji 3000", "dapat duit raya 100"])
      assert.equal(clauseDirection(c), "in", c);
    for (const c of ["tak dapat parking", "tidak dapat RM50 pun", "the shop sold out", "they sell nasi lemak here", "send me the bill", "give me a minute"])
      assert.equal(clauseDirection(c), null, c);
    // A spending word beside them is the clause's own way.
    assert.equal(clauseDirection("tak dapat parking, bayar RM5"), "out");
    assert.equal(clauseDirection("the shop sold out so I bought bread 4 ringgit"), "out");
    assert.equal(clauseDirection("send me the bill, paid 80"), "out");
  });
});
