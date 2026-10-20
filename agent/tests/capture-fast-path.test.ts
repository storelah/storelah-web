/**
 * The web capture pipeline's model-free decisions (src/lib/ingest): the fast-path record for typical utterances in
 * English, Malay and Manglish, when the LLM must extract instead, the "none of these" rescue rule, the routing
 * scores, Jev's pick questions, and the per-tenant schema cache. No network, no database.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Field, FieldOptions, FieldType } from "@/lib/db/schema";
import { CLASSIFIER_WORDS, isShareWord, parseValues } from "@/lib/ingest/parse";
import { APP_TZ, localDate } from "@/lib/ingest/clock";
import { buildRecord, clockAt, ENTRY_TZ, type Clock } from "@/lib/ingest/record";
import { captureScopes, extractOrHold, holdsOnExtractFailure, llmReason, numericDoubt, numericReason, rescue, routeOutcome, severalItems, tableScores } from "@/lib/ingest/plan";
import { cachedSchema, invalidateTenantSchema } from "@/lib/ingest/schema-cache";
import type { JevAnswer, RecordTable } from "@/lib/ingest/types";
import { buildQuestions, NONE, type AppCtx } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/questions";
import { COLLECTIONS } from "./fixtures/schema";

const clock: Clock = { today: "2026-10-06", now: "2026-10-06T12:00:00+08:00" };
const ctx = { ...clock, timeZone: "Asia/Kuala_Lumpur" };
const cfg = { label: 0.5, pick: 0.6, spanWords: 8, noteWords: 40, rescueTable: 0.2, rescueFloor: 0.05 };

let n = 0;
function field(key: string, label: string, type: FieldType, options: FieldOptions = {}): Field {
  return { id: `f${++n}`, tenantId: "t", collectionId: "c", key, label, type, required: false, options, description: "", position: n };
}
const choices = (...xs: string[]) => ({ choices: xs.map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })) });

/** Tables shaped like the real ones in the database (2026-10-06). */
const EXPENSES: RecordTable = {
  key: "c0",
  requiredFieldKeys: [],
  fields: [
    field("item", "Item", "text"),
    field("amount", "Amount", "currency"),
    field("category", "Category", "select", choices("food", "transport", "other")),
    field("payment", "Payment", "select", choices("cash", "card", "ewallet")),
    field("date", "Date", "date", { defaultNow: true }),
  ],
};
const INVOICES: RecordTable = {
  key: "c1",
  requiredFieldKeys: [],
  fields: [field("client", "Client", "text"), field("project", "Project", "text"), field("amount", "Amount", "currency"), field("date_sent", "Date sent", "date"), field("status", "Status", "select", choices("draft", "sent", "paid"))],
};
const WORKOUTS: RecordTable = {
  key: "c2",
  requiredFieldKeys: [],
  fields: [field("date", "Date", "date", { defaultNow: true }), field("exercise", "Exercise", "text"), field("weight", "Weight", "number", { unit: "kg" }), field("sets", "Sets", "number"), field("reps", "Reps", "number")],
};
const INCOME: RecordTable = {
  key: "c3",
  requiredFieldKeys: [],
  fields: [field("entry_date", "Date", "date", { defaultNow: true }), field("amount", "Amount", "currency"), field("source", "Source", "select", choices("salary", "freelance")), field("notes", "Notes", "text")],
};

const label = (choice: string, p = 0.9): JevAnswer => ({ choice, probabilities: { [choice]: p, not_mentioned: 1 - p }, confidence: p });

function fast(table: RecordTable, text: string, answers: Record<string, JevAnswer> = {}) {
  const parsed = parseValues(text, ctx);
  const built = buildRecord(table, text, parsed, answers, cfg, clock);
  return { parsed, built, several: severalItems(text, parsed), reason: llmReason(table, text, parsed, built, cfg), doubt: numericDoubt(table, text, parsed, built) };
}

// ---------- Fast path: one item, no LLM ----------

test("an entry is dated by when it was said, not when it is processed (a resumed job, an upload sent late)", () => {
  // Said on 17 Oct at 13:00 in Kuala Lumpur (the capture's created_at), processed on 19 Oct.
  const said = clockAt("Asia/Kuala_Lumpur", new Date("2026-10-17T05:00:00Z"));
  assert.deepEqual(said, { today: "2026-10-17", now: "2026-10-17T13:00:00+08:00" });
  const text = "Teh tarik RM2.50";
  const built = buildRecord(EXPENSES, text, parseValues(text, { ...said, timeZone: "Asia/Kuala_Lumpur" }), {}, cfg, said);
  assert.equal(built.data.date, "2026-10-17");
  // "semalam" (yesterday) is the day before it was said.
  const late = "beli barang dapur 45 hinggit semalam";
  assert.equal(buildRecord(EXPENSES, late, parseValues(late, { ...said, timeZone: "Asia/Kuala_Lumpur" }), {}, cfg, said).data.date, "2026-10-16");
  // Late at night in KL is still that local day, though UTC has not reached it.
  assert.equal(clockAt("Asia/Kuala_Lumpur", new Date("2026-10-17T16:30:00Z")).today, "2026-10-18");
});

test("a voice entry is dated in the app's zone, the day a typed entry and the records' 'today' use, wherever the tenant is", () => {
  // 21:00 on 20 Oct in New York is 09:00 on 21 Oct in Kuala Lumpur (APP_TZ): the form, the records routes and the
  // period queries call that moment the 21st, so the capture must too.
  const at = new Date("2026-10-21T01:00:00Z");
  const said = clockAt(ENTRY_TZ, at);
  assert.equal(said.today, localDate(APP_TZ, at));
  assert.equal(said.today, "2026-10-21");
  const text = "Teh tarik RM2.50";
  assert.equal(buildRecord(EXPENSES, text, parseValues(text, { ...said, timeZone: ENTRY_TZ }), {}, cfg, said).data.date, "2026-10-21");
  assert.notEqual(clockAt("America/New_York", at).today, said.today);
});

test("fast path: a time said right before RM<amount> is cut from the item ('Lunch at 1pm RM12')", () => {
  const r = fast(EXPENSES, "Lunch at 1pm RM12", { "label:c0:category": label("food") });
  assert.equal(r.built.data.item, "Lunch");
  assert.equal(r.built.data.amount, 12);
  assert.equal(r.built.data.date, "2026-10-06");
  assert.deepEqual(r.built.unused, []);
});

test("fast path: 'I spent 55 ringgit on KBBQ' fills amount, item, label and today's date", () => {
  const r = fast(EXPENSES, "I spent 55 ringgit on KBBQ.", { "label:c0:category": label("food") });
  assert.equal(r.several, null);
  assert.equal(r.reason, null);
  assert.deepEqual(r.built.data, { item: "KBBQ", amount: 55, category: "food", payment: null, date: "2026-10-06" });
});

test("fast path (Malay): 'beli barang dapur 45 hinggit semalam' → 45, yesterday", () => {
  const r = fast(EXPENSES, "beli barang dapur 45 hinggit semalam");
  assert.equal(r.several, null);
  assert.equal(r.reason, null);
  assert.equal(r.built.data.amount, 45);
  assert.equal(r.built.data.date, "2026-10-05");
  assert.equal(r.built.data.item, "barang dapur");
});

test("fast path (Manglish): 'nasi lemak lima ringgit, bayar cash' → the payment label is not left in the item", () => {
  const r = fast(EXPENSES, "nasi lemak lima ringgit, bayar cash", { "label:c0:payment": label("cash"), "label:c0:category": label("food") });
  assert.equal(r.reason, null);
  assert.deepEqual(r.built.data, { item: "nasi lemak", amount: 5, category: "food", payment: "cash", date: "2026-10-06" });
});

test("fast path (Manglish): 'Nasi Lemak. 5 ringgit. Paid cash.' and 'teh tarik dua ringgit lah'", () => {
  const a = fast(EXPENSES, "Nasi Lemak. 5 ringgit. Paid cash.", { "label:c0:payment": label("cash") });
  assert.equal(a.reason, null);
  assert.equal(a.built.data.item, "Nasi Lemak");
  assert.equal(a.built.data.amount, 5);
  const b = fast(EXPENSES, "uh teh tarik dua ringgit lah");
  assert.equal(b.reason, null);
  assert.equal(b.built.data.item, "teh tarik");
  assert.equal(b.built.data.amount, 2);
});

test("fast path: salary into a note-like field, 'gaji 3500 masuk hari ni'", () => {
  const r = fast(INCOME, "gaji 3500 masuk hari ni", { "label:c3:source": label("salary") });
  assert.equal(r.reason, null);
  assert.equal(r.built.data.amount, 3500);
  assert.equal(r.built.data.source, "salary");
  assert.equal(r.built.data.entry_date, "2026-10-06");
});

test("fast path: workout fields named after units take their quantities ('3 sets of 12 reps', '60kg')", () => {
  const r = fast(WORKOUTS, "bench press 3 sets 12 reps 60kg");
  assert.equal(r.several, null);
  assert.equal(r.reason, null);
  assert.deepEqual(r.built.data, { date: "2026-10-06", exercise: "bench press", weight: 60, sets: 3, reps: 12 });
});

/** The Water template's Drinks table (2026-10-19): a datetime and an amount in ml, no text field. */
const DRINKS: RecordTable = {
  key: "c4",
  requiredFieldKeys: [],
  fields: [field("drank_at", "When", "datetime", { defaultNow: true }), field("amount", "Amount", "number", { unit: "ml" })],
};
const RUNS: RecordTable = {
  key: "c5",
  requiredFieldKeys: [],
  fields: [field("date", "Date", "date", { defaultNow: true }), field("distance", "Distance", "number", { unit: "km" }), field("duration", "Duration", "number", { unit: "minutes" })],
};

test("a unit field converts litres and miles, and never takes a quantity in a unit it cannot convert", () => {
  assert.equal(fast(DRINKS, "Water 1.5l").built.data.amount, 1500);
  assert.equal(fast(DRINKS, "water 2 litres").built.data.amount, 2000);
  assert.equal(fast(DRINKS, "250 millilitres of water").built.data.amount, 250);
  assert.equal(fast(RUNS, "ran 3 miles in 30 minutes").built.data.distance, 4.828);
  // "2 glasses" has no ml size: the amount stays empty and the capture goes to the LLM, not saved as 2 ml.
  const glasses = fast(DRINKS, "2 glasses of water");
  assert.equal(glasses.built.data.amount, null);
  assert.equal(glasses.reason, "a value went into no field");
  // A unit field still never takes a bare number ("run 30" could be minutes or km).
  assert.equal(fast(RUNS, "run 30").built.data.distance, null);
});

test("fast path: several amounts resolved by Jev's confident pick are not ambiguous", () => {
  const text = "parking RM3 for the RM40 dinner";
  const parsed = parseValues(text, ctx);
  const amounts = parsed.candidates.filter((c) => c.role === "amount");
  assert.equal(amounts.length, 2);
  const built = buildRecord(EXPENSES, text, parsed, { "pick:amount": label(amounts[0].key, 0.8) }, cfg, clock);
  assert.equal(built.data.amount, 3);
  assert.deepEqual(built.ambiguous, []);
});

// ---------- When the LLM extracts instead ----------

test("several items → LLM: two amounts, or a list ('and', 'dan', 'each')", () => {
  assert.equal(fast(EXPENSES, "Ten ringgit nasi lemak and five ringgit coffee.").several, "several amounts");
  assert.equal(fast(EXPENSES, "nasi lemak 10 ringgit, teh tarik 5 ringgit").several, "several amounts");
  assert.equal(fast(EXPENSES, "Nasi lemak, fried rice, and chicken curry mee. Each of them is ten ringgit.").several, "list words");
  assert.equal(fast(EXPENSES, "roti canai dan teh tarik 8 ringgit").several, "list words");
  assert.equal(fast(WORKOUTS, "squat 3 sets, deadlift 4 sets").several, "several quantities in one unit");
});

test("a fraction said before a scale word, a leading scale word, grand and seringgit: the record holds the said value", () => {
  const said: [string, number, string][] = [
    ["rumah dua setengah juta", 2500000, "rumah"],
    ["house two and a half million", 2500000, "house"],
    ["house 2 and a half million", 2500000, "house"],
    ["kereta dua setengah ribu", 2500, "kereta"],
    ["sofa one and a half thousand", 1500, "sofa"],
    ["sofa satu setengah ribu", 1500, "sofa"],
    ["sofa setengah juta", 500000, "sofa"],
    ["rumah tiga suku juta", 750000, "rumah"],
    ["shoes hundred fifty", 150, "shoes"],
    ["phone thousand two hundred", 1200, "phone"],
    ["car hundred and fifty thousand", 150000, "car"],
    ["car fifty grand", 50000, "car"],
    ["kopi seringgit", 1, "kopi"],
  ];
  for (const [text, amount, item] of said) {
    const { data } = fast(EXPENSES, text).built;
    assert.equal(data.amount, amount, text);
    assert.equal(data.item, item, text);
  }
});

test("safety net: a number read through a complex construction goes to EXTRACT; plain numbers stay on the fast path", () => {
  for (const t of ["nasi lemak 5", "RM12.50", "grab 15", "coffee five", "lunch twelve ringgit"]) {
    assert.equal(fast(EXPENSES, t).reason, null, t);
  }
  for (const t of ["car fifty grand", "house quarter of a million", "sofa one and a half thousand", "kopi seringgit", "kuih seringgit lima puluh", "lunch seven fifty", "teh 80 sen", "tv 3k", "house a third of a million", "hotel 10 grand hotel"]) {
    assert.ok(fast(EXPENSES, t).reason, t);
  }
  assert.equal(fast(EXPENSES, "car fifty grand").reason, "a number said in words that needs reading");
  assert.equal(fast(EXPENSES, "kuih seringgit lima puluh").reason, "a number said in words that needs reading");
  // A table with no numeric field has nothing for the number: the reading does not matter there.
  const notes: RecordTable = { key: "c9", requiredFieldKeys: [], fields: [field("note", "Note", "text")] };
  assert.notEqual(fast(notes, "car fifty grand").reason, "a number said in words that needs reading");
});

test("'one' then a number after a determiner and a noun never fast-saves the second word: EXTRACT reads it", () => {
  for (const text of ["my lunch one twenty", "my haircut one ten", "the cake one thirty five", "the dinner one sixty", "paid my mechanic one eighty", "gift for my mum one fifty", "shoes for my sister one ninety nine", "my rent one thousand", "gift for my wife one hundred ringgit"]) {
    const r = fast(EXPENSES, text);
    assert.equal(r.reason, "a number said in words that needs reading", text);
    assert.ok(![20, 10, 35, 60, 80, 50, 99, null].includes(r.built.data.amount as number | null), `${text}: ${r.built.data.amount}`);
  }
  assert.equal(fast(EXPENSES, "my rent one thousand").built.data.amount, 1000);
  assert.equal(fast(EXPENSES, "gift for my wife one hundred ringgit").built.data.amount, 100);
});

test("any doubt about the numbers goes to EXTRACT: a number word left in the text, a correction, a range, money with no amount, '1.5 k'", () => {
  const doubted = [
    // A number word left unread in the item.
    "rent a grand",
    "lunch twelve no fifteen ringgit",
    "my lunch one, twenty",
    // A correction cue before a number.
    "lunch 12 ringgit, sorry, 15",
    "lunch 12 ringgit I mean 15",
    "lunch 12 eh 15",
    "makan 12 ringgit, bukan, 15 ringgit",
    // A range or alternatives.
    "lunch 15 or 20",
    "lunch 15 to 20 ringgit",
    "lunch 15-20",
    "makan antara 15 dan 20",
    "dinner between 30 and 40 ringgit",
    // A money word with the money field empty.
    "lunch a dollar",
    // "k" said after digits.
    "tv 1.5 k",
    "tv 1.5k",
    "paid 1.5 k",
  ];
  for (const text of doubted) {
    const r = fast(EXPENSES, text);
    assert.ok(r.reason || r.several, `${text}: fast-saved`);
    assert.ok(r.doubt, `${text}: no numeric doubt`);
    assert.ok(numericReason(r.doubt), text);
  }
  assert.equal(fast(EXPENSES, "lunch a dollar").reason, "money said but no amount read");
  assert.equal(fast(EXPENSES, "lunch 15 to 20 ringgit").reason, "a range of numbers");
  assert.equal(fast(EXPENSES, "lunch 12 ringgit, sorry, 15").reason, "a correction before a number");
  assert.equal(fast(EXPENSES, "rent a grand").reason, "a number word left in the text");
  for (const text of ["nasi lemak 5", "RM12.50", "coffee five", "lunch twelve ringgit", "grab 15", "kopi o kosong 3 ringgit"]) {
    const r = fast(EXPENSES, text);
    assert.equal(r.reason, null, text);
    assert.equal(r.doubt, null, text);
  }
});

/** A shop's sales: what was sold, how many, for how much. */
const SALES: RecordTable = {
  key: "c6",
  requiredFieldKeys: [],
  fields: [field("item", "Item", "text"), field("quantity", "Quantity", "number"), field("amount", "Amount", "currency")],
};

/** Numbers that went into no field once the numeric fields were filled: each was silently dropped on the fast path. */
/** A night's sleep in hours. */
const SLEEP: RecordTable = { key: "c7", requiredFieldKeys: [], fields: [field("note", "Note", "text"), field("slept", "Slept", "number", { unit: "hours" })] };
/** A body-weight log in kg, a step count and a run log that also counts laps. */
const WEIGHTS: RecordTable = { key: "c8", requiredFieldKeys: [], fields: [field("date", "Date", "date", { defaultNow: true }), field("weight", "Weight", "number", { unit: "kg" })] };
const STEPS: RecordTable = { key: "c9", requiredFieldKeys: [], fields: [field("date", "Date", "date", { defaultNow: true }), field("steps", "Steps", "number")] };
const LAP_RUNS: RecordTable = { ...RUNS, key: "c10", fields: [...RUNS.fields, field("laps", "Laps", "number")] };
const UNUSED_NUMBER_PROBES: [RecordTable, string][] = [
  // A correction said after the amount.
  [EXPENSES, "lunch 12 ringgit wait 15"],
  [EXPENSES, "lunch 12 ringgit hmm 15"],
  [EXPENSES, "lunch 12 ringgit salah 15"],
  [EXPENSES, "lunch 12 ringgit oops 15"],
  [EXPENSES, "lunch 12 ringgit make that 15"],
  [EXPENSES, "lunch 12 ringgit scratch that 15"],
  [EXPENSES, "lunch 12 ringgit change to 15"],
  [EXPENSES, "lunch 12 ringgit tukar 15"],
  [EXPENSES, "lunch 12 ringgit betulkan 15"],
  [SALES, "5 cakes 10 ringgit wait 6 cakes"],
  [SALES, "5 cakes 10 ringgit 6 cakes"],
  // A second item's price with no currency word.
  [EXPENSES, "lunch fifteen ringgit dinner twenty"],
  // A multiplication.
  [EXPENSES, "lunch 12 x 2"],
  [EXPENSES, "lunch 12 × 2"],
  [EXPENSES, "lunch 12 times 2"],
  [EXPENSES, "lunch 12 kali 2"],
  // Trailing minutes beside an hour.
  [RUNS, "ran 10 km 1 hour 5 minutes"],
  [RUNS, "ran 21 km 2 hours 10 min"],
  // A list of reps.
  [WORKOUTS, "bench 60 kg 3 sets 10, 10, 8 reps"],
  [WORKOUTS, "bench 60 kg 3 sets 12 10 8 reps"],
  // A total or corrected price said after the amount, followed by a linking, total or time word.
  [EXPENSES, "dinner 80 ringgit 100 with tip"],
  [EXPENSES, "dinner 80 ringgit, 92 after service charge"],
  [EXPENSES, "lunch 12 ringgit 14 with tax"],
  [EXPENSES, "lunch 12 ringgit 18 total"],
  [EXPENSES, "taxi 25 ringgit 30 with toll"],
  [EXPENSES, "makan 12 ringgit, 15 dengan air"],
  [EXPENSES, "makan 12 ringgit 15 termasuk air"],
  [EXPENSES, "makan 12 ringgit 18 semua"],
  [EXPENSES, "lunch 12 ringgit 20 tadi"],
  // A second item's count.
  [SALES, "sold 5 cakes 50 ringgit, 3 cupcakes"],
  // Seconds beside minutes.
  [RUNS, "ran 5 km 28 min 45 seconds"],
  [RUNS, "ran 5 km 28 minutes 45 sec"],
  [RUNS, "ran 50 minutes 30 seconds"],
  [RUNS, "ran 5 km 30 minutes 20 seconds"],
  // A hedge, correction or adjustment word after a later number: only a counted noun keeps it on the fast path.
  [EXPENSES, "lunch 12 ringgit, 15 actually"],
  [EXPENSES, "lunch 12 ringgit 15 sorry"],
  [EXPENSES, "lunch 12 ringgit, 15 i mean"],
  [EXPENSES, "lunch 12 ringgit 15 i think"],
  [EXPENSES, "lunch 12 ringgit 15 instead"],
  [EXPENSES, "lunch 12 ringgit 15 maybe"],
  [EXPENSES, "makan 12 ringgit, 15 sebenarnya"],
  [EXPENSES, "makan 12 ringgit 15 rasanya"],
  [EXPENSES, "makan 12 ringgit 15 kot"],
  [EXPENSES, "dinner 80 ringgit 92 nett"],
  [EXPENSES, "dinner 80 ringgit 92 net"],
  [EXPENSES, "dinner 80 ringgit 100 inc tip"],
  [EXPENSES, "dinner 80 ringgit, 72 lepas diskaun"],
  [EXPENSES, "dinner 80 ringgit, 72 selepas diskaun"],
  [EXPENSES, "dinner 80 ringgit, 92 paid"],
  [SLEEP, "slept 6 hours, 8 actually"],
  [DRINKS, "water 500 ml 750 actually"],
  [STEPS, "walked 8000 steps, 9000 actually"],
  [WEIGHTS, "weight 70 kg 69.8 actually"],
  [WORKOUTS, "bench 60kg 3 sets 10 reps 12 actually"],
  // An earlier item's price said before the placed amount, the currency said once at the end.
  [EXPENSES, "breakfast 8 lunch 15 ringgit"],
  [EXPENSES, "kopi 2 roti 3 ringgit"],
  [EXPENSES, "teh tarik 2 nasi lemak 5 ringgit"],
  [EXPENSES, "nasi lemak 5, teh tarik 2 ringgit"],
  [EXPENSES, "grab 15 lunch 12 ringgit"],
  [EXPENSES, "petrol 50 toll 10 ringgit"],
  // An earlier item's price said after an item word, whatever noun follows it (a plural included).
  [EXPENSES, "lunch 12 drinks 5 ringgit"],
  [EXPENSES, "snacks 10 drinks 5 ringgit"],
  [EXPENSES, "groceries 80 drinks 20 ringgit"],
  [EXPENSES, "coffee 8 pastries 12 ringgit"],
  [EXPENSES, "nasi lemak 5 drinks 3 ringgit"],
  [EXPENSES, "grab 15 groceries 80 ringgit"],
  [EXPENSES, "taxi 20 tickets 50 ringgit"],
  // A count kept beside a price per unit: the unit price would be saved as the total.
  [EXPENSES, "3 coffees 5 ringgit per cup"],
  [EXPENSES, "3 coffees RM5 a cup"],
  [EXPENSES, "2 tickets 15 ringgit per person"],
  [EXPENSES, "dinner 4 pax 30 ringgit per pax"],
  [EXPENSES, "beli 3 kopi 2 ringgit secawan"],
  [EXPENSES, "2 nasi lemak 5 ringgit sebungkus"],
  [EXPENSES, "chicken 2 kg 12 ringgit per kg"],
  [EXPENSES, "petrol 20 litres 2.05 per litre"],
  [EXPENSES, "3 coffees 5 ringgit each"],
  [SALES, "3 coffees 5 ringgit per cup"],
  [SALES, "beli 3 kopi 2 ringgit secawan"],
  // A multiplier said after the value.
  [DRINKS, "water 500 ml 3 times"],
  [EXPENSES, "coffee 5 ringgit 2 times"],
  [EXPENSES, "coffee 5 ringgit 2x"],
  [EXPENSES, "coffee 5 ringgit x2"],
  [EXPENSES, "kopi 5 ringgit kali 2"],
];
/** Common entries whose leftover number counts something no field holds, said before the price or apart from it. */
const UNUSED_NUMBER_FAST: [RecordTable, string][] = [
  [EXPENSES, "3 coffees 15 ringgit"],
  [EXPENSES, "beli 2 kilo ayam 20 ringgit"],
  [EXPENSES, "petrol 40 litres 80"],
  [EXPENSES, "kfc 2 piece 15"],
  [EXPENSES, "lunch 20 ringgit 3 people"],
  [EXPENSES, "coffee 12 ringgit 2 cups"],
  [EXPENSES, "grab 15 ringgit 10 km"],
  [EXPENSES, "lunch 12 ringgit for 2 people"],
  [EXPENSES, "makan 12 ringgit 2 orang"],
  [EXPENSES, "lunch 30 ringgit for 3 of us"],
  [EXPENSES, "Mamak 25 ringgit for 3 of us"],
  [EXPENSES, "parking 6 ringgit 3 hours"],
  [LAP_RUNS, "ran 5 km 30 min 5 laps"],
  [SLEEP, "slept 7 hours woke at 6"],
  [RUNS, "5 km 30 min 2 laps"],
  [WORKOUTS, "bench 60 kg 3 sets 10 reps"],
  // Correction words that are also everyday verbs, said with one number.
  [EXPENSES, "tukar minyak 150 ringgit"],
  [EXPENSES, "tukar tayar 400 ringgit"],
  [EXPENSES, "betulkan kereta 300 ringgit"],
  [EXPENSES, "change to new phone plan 50 ringgit"],
  // A count said before the price with a counted noun or its unit, and counts or times said after it.
  [EXPENSES, "2 piece kfc 15"],
  [EXPENSES, "beli 3 kg ayam 30 ringgit"],
  [EXPENSES, "telur 30 biji 15 ringgit"],
  // A count that opens the entry, any noun after it (Malay and singular too), or a classifier in any position.
  [EXPENSES, "2 roti canai 3 ringgit"],
  [EXPENSES, "2 teh tarik 4 ringgit"],
  [EXPENSES, "3 nasi lemak 15 ringgit"],
  [EXPENSES, "3 teh 6 ringgit"],
  [EXPENSES, "2 kopi o 4 ringgit"],
  [EXPENSES, "5 kek 50 ringgit"],
  [EXPENSES, "2 tiket wayang 30 ringgit"],
  [EXPENSES, "2 burger 20 ringgit"],
  [EXPENSES, "6 apple 12 ringgit"],
  [EXPENSES, "beli 3 kopi 6 ringgit"],
  [EXPENSES, "bought 2 burgers 20 ringgit"],
  [EXPENSES, "dinner 4 pax 120 ringgit"],
  [EXPENSES, "dinner 80 ringgit 4 pax"],
  [EXPENSES, "movie 15 ringgit 2 tickets"],
  [EXPENSES, "lunch 12 ringgit at 1pm"],
  [EXPENSES, "3 days ago lunch 12 ringgit"],
  [RUNS, "ran 5 km in 30 minutes"],
  [DRINKS, "water 500 ml 2 glasses"],
  [EXPENSES, "petrol 50 ringgit 20 litres"],
  // A count said after when it happened still opens the entry.
  [EXPENSES, "yesterday 2 coffees 10 ringgit"],
  [EXPENSES, "yesterday bought 3 coffees 15 ringgit"],
  [EXPENSES, "today 2 coffees 10 ringgit"],
  [EXPENSES, "this morning 2 coffees 10 ringgit"],
  [EXPENSES, "on monday 2 coffees 10 ringgit"],
  [EXPENSES, "semalam beli 3 kopi 6 ringgit"],
  [EXPENSES, "semalam 3 kopi 6 ringgit"],
  [EXPENSES, "tadi 2 roti 4 ringgit"],
];

test("a number that went into no field after others were filled goes to EXTRACT; common entries stay on the fast path", () => {
  for (const [table, text] of UNUSED_NUMBER_PROBES) {
    const r = fast(table, text);
    assert.ok(r.reason || r.several, `${text}: fast-saved ${JSON.stringify(r.built.data)}`);
    assert.ok(r.doubt && numericReason(r.doubt), `${text}: no numeric doubt`);
  }
  assert.equal(fast(EXPENSES, "lunch 12 ringgit wait 15").doubt, "a correction before a number");
  assert.equal(fast(EXPENSES, "lunch 12 x 2").doubt, "a multiplication of numbers");
  assert.equal(fast(EXPENSES, "lunch fifteen ringgit dinner twenty").doubt, "a later number went into no field");
  assert.equal(fast(RUNS, "ran 10 km 1 hour 5 minutes").doubt, "a value of the same kind went into no field");
  assert.equal(fast(WORKOUTS, "bench 60 kg 3 sets 10, 10, 8 reps").doubt, "a list of numbers went into no field");
  assert.equal(fast(WORKOUTS, "bench 60 kg 3 sets 12 10 8 reps").doubt, "a list of numbers went into no field");
  assert.equal(fast(EXPENSES, "dinner 80 ringgit 100 with tip").doubt, "a later number went into no field");
  assert.equal(fast(EXPENSES, "lunch 12 ringgit tukar 15").doubt, "a correction before a number");
  assert.equal(fast(SALES, "sold 5 cakes 50 ringgit, 3 cupcakes").doubt, "a second item's count went into no field");
  assert.equal(fast(RUNS, "ran 5 km 28 min 45 seconds").doubt, "a value of the same kind went into no field");
  assert.equal(fast(EXPENSES, "breakfast 8 lunch 15 ringgit").doubt, "an earlier number went into no field");
  assert.equal(fast(EXPENSES, "nasi lemak 5, teh tarik 2 ringgit").doubt, "an earlier number went into no field");
  for (const text of ["lunch 12 drinks 5 ringgit", "taxi 20 tickets 50 ringgit", "kopi 2 roti 3 ringgit"]) assert.equal(fast(EXPENSES, text).doubt, "an earlier number went into no field", text);
  for (const text of ["3 coffees 5 ringgit per cup", "3 coffees RM5 a cup", "2 tickets 15 ringgit per person", "dinner 4 pax 30 ringgit per pax", "beli 3 kopi 2 ringgit secawan", "2 nasi lemak 5 ringgit sebungkus", "chicken 2 kg 12 ringgit per kg", "petrol 20 litres 2.05 per litre", "3 coffees 5 ringgit each"]) {
    assert.equal(fast(EXPENSES, text).doubt, "a price or value per unit", text);
    assert.equal(fast(SALES, text).doubt, "a price or value per unit", text);
  }
  for (const text of ["coffee 5 ringgit 2 times", "coffee 5 ringgit 2x"]) assert.equal(fast(EXPENSES, text).doubt, "a value said with a multiplier", text);
  assert.equal(fast(DRINKS, "water 500 ml 3 times").doubt, "a value said with a multiplier");
  assert.equal(fast(EXPENSES, "yesterday lunch 12 drinks 5 ringgit").doubt, "an earlier number went into no field");
  const sales: [RecordTable, string][] = ["3 coffees 15 ringgit", "kfc 2 piece 15", "2 piece kfc 15", "beli 2 kilo ayam 20 ringgit", "beli 3 kg ayam 30 ringgit", "telur 30 biji 15 ringgit"].map((t) => [SALES, t]);
  for (const [table, text] of [...UNUSED_NUMBER_FAST, ...sales]) {
    const r = fast(table, text);
    assert.equal(r.several, null, text);
    assert.equal(r.reason, null, text);
    assert.equal(r.doubt, null, text);
  }
});

test("a price per unit said as 'a' / 'an' / 'one' / 'satu' / '1' and a unit after any price goes to EXTRACT; plain counts stay fast", () => {
  const perUnit: [RecordTable, string][] = [
    [EXPENSES, "coffee 2 cups 2.50 a cup"],
    [SALES, "coffee 2 cups 2.50 a cup"],
    [EXPENSES, "petrol 20 litres 2.05 a litre"],
    [EXPENSES, "parking 2 hours 3 an hour"],
    [EXPENSES, "3 coffees 5 ringgit one cup"],
    [EXPENSES, "3 coffees 5 ringgit 1 cup"],
    [EXPENSES, "3 beers 8 ringgit one can"],
    [EXPENSES, "coffee 3 cups 2.50 one cup"],
    [SALES, "3 coffees 5 ringgit one cup"],
    [EXPENSES, "kopi 3 cawan 2 ringgit satu cawan"],
  ];
  for (const [table, text] of perUnit) {
    const r = fast(table, text);
    assert.equal(r.doubt, "a price or value per unit", `${text}: ${JSON.stringify(r.built.data)}`);
  }
  for (const text of ["3 coffees 15 ringgit", "petrol 50 ringgit 20 litres", "lunch 12 ringgit at 1pm", "dinner 4 pax 120 ringgit"]) {
    const r = fast(EXPENSES, text);
    assert.equal(r.reason, null, text);
    assert.equal(r.doubt, null, text);
  }
  // "sekali" ("once", "together") is no Malay se- per-unit word.
  assert.notEqual(fast(EXPENSES, "makan 20 ringgit sekali").doubt, "a price or value per unit");
});

test("a share or per-unit word from the one shared list, said after or before a price beside another number, goes to EXTRACT", () => {
  for (const text of [
    "2 tiket wayang 15 ringgit sorang",
    "dinner 3 people 40 ringgit sorang",
    "makan 4 orang 15 ringgit masing-masing",
    "makan 4 orang seorang 15 ringgit",
    "beli 4 durian sebiji 10 ringgit",
    "beli 3 kopi, secawan 2 ringgit",
    "parking 2 hours 3 ringgit hourly",
    "beli kain 3 meter 10 ringgit semeter",
    "3 coffees 5 ringgit apiece",
    "3 coffees @ RM5",
  ]) {
    const r = fast(EXPENSES, text);
    assert.equal(r.doubt, "a price or value per unit", `${text}: ${JSON.stringify(r.built.data)}`);
  }
  for (const word of ["per", "each", "apiece", "setiap", "tiap", "every", "seorang", "sorang", "masing-masing", "masing", "hourly", "daily", "secawan", "segelas", "sebungkus", "sebiji", "sekeping", "sekilo", "seliter", "semeter", "sejam", "sebulan"]) {
    assert.ok(isShareWord(word), word);
  }
  for (const word of ["sekali", "semalam", "seratus", "coffee"]) assert.ok(!isShareWord(word), word);
});

test("a single number said per month or per unit stays fast; a time after the price is no unit", () => {
  const single: [RecordTable, string][] = [
    [EXPENSES, "rent 1200 ringgit a month"],
    [EXPENSES, "internet 129 ringgit per month"],
    [EXPENSES, "netflix 55 ringgit a month"],
    [EXPENSES, "gym 150 ringgit every month"],
    [EXPENSES, "insurance 200 ringgit sebulan"],
    [EXPENSES, "parking 3 ringgit an hour"],
    [INCOME, "gaji 5000 ringgit sebulan"],
    [INCOME, "salary 5000 ringgit a month"],
    [EXPENSES, "lunch 12 ringgit 1 pm"],
    [EXPENSES, "lunch 12 ringgit 1 p.m."],
    [EXPENSES, "lunch 12 ringgit at 1pm"],
    [EXPENSES, "lunch 2 people 12 ringgit 1 pm"],
  ];
  for (const [table, text] of single) {
    const r = fast(table, text);
    assert.equal(r.reason, null, text);
    assert.equal(r.doubt, null, text);
  }
  for (const text of ["3 coffees 5 ringgit per cup", "coffee 2 cups 2.50 a cup", "petrol 20 litres 2.05 a litre"]) assert.equal(fast(EXPENSES, text).doubt, "a price or value per unit", text);
});

test("a count said after who did it or a speaker verb opens the entry; after an item word it may be a price", () => {
  for (const text of [
    "I had 2 coffees 10 ringgit",
    "I ate 2 burgers 20 ringgit",
    "ordered 2 pizzas 50 ringgit",
    "drank 2 beers 30 ringgit",
    "paid for 2 tickets 30 ringgit",
    "we had 3 coffees 15 ringgit",
    "makan 2 roti canai 3 ringgit",
    "minum 2 teh tarik 4 ringgit",
    "tapau 2 nasi lemak 10 ringgit",
  ]) {
    const r = fast(EXPENSES, text);
    assert.equal(r.several, null, text);
    assert.equal(r.reason, null, text);
    assert.equal(r.doubt, null, text);
  }
  for (const text of ["lunch 12 drinks 5 ringgit", "kopi 2 roti 3 ringgit", "paid 12 drinks 5 ringgit", "spent 12 drinks 5 ringgit"]) {
    assert.equal(fast(EXPENSES, text).doubt, "an earlier number went into no field", text);
  }
});

test("a time of day, a pronoun, a verb or 'tapi' after an earlier number names nothing it counts: EXTRACT", () => {
  for (const text of [
    "pagi 5 tengahari 12 malam 15 ringgit",
    "morning 8 evening 15 ringgit",
    "morning 8 night 15 ringgit",
    "night 8 morning 15 ringgit",
    "tengahari 12 malam 15 ringgit",
    "pagi 5 tengah hari 12 ringgit",
    "morning 8 afternoon 12 ringgit",
    "morning 8 noon 12 ringgit",
    "morning 8 lunchtime 12 ringgit",
    "got 50 spent 30 ringgit",
    "won 50 lost 30 ringgit",
    "got 50 earned 30 ringgit",
    "saya 50 dia 30 ringgit",
    "we 50 they 30 ringgit",
    "order 15 tapi 12 ringgit",
  ]) {
    const r = fast(EXPENSES, text);
    assert.ok(r.doubt && numericReason(r.doubt), `${text}: fast-saved ${JSON.stringify(r.built.data)}`);
  }
  assert.equal(fast(EXPENSES, "tengahari 12 malam 15 ringgit").doubt, "a time of day said after another");
  // A count after when it happened, and food said with an "-ed" word, still open the entry.
  for (const text of ["this morning 2 coffees 10 ringgit", "pagi 2 roti 4 ringgit", "beli 2 iced latte 20 ringgit", "2 fried chicken 15 ringgit"]) {
    assert.equal(fast(EXPENSES, text).doubt, null, text);
  }
});

test("a count a bill is shared by goes to EXTRACT: the amount may be the whole bill or each share", () => {
  for (const text of [
    "dinner 120 ringgit split 4 ways",
    "dinner 120 ringgit split between 4 people",
    "dinner 120 ringgit split among 4 friends",
    "dinner 120 ringgit shared by 4 people",
    "dinner 120 ringgit, 4 people split",
    "dinner 120 ringgit 4 of us shared",
    "makan 120 ringgit bahagi 4 orang",
    "makan 120 ringgit kongsi 4 orang",
    "makan 120 ringgit kongsi dengan 4 orang",
    "makan 120 ringgit belah 4",
    "4 people split dinner 120 ringgit",
  ]) {
    const r = fast(EXPENSES, text);
    assert.equal(r.doubt, "a bill shared by a count", `${text}: fast-saved ${JSON.stringify(r.built.data)}`);
    assert.ok(numericReason(r.doubt), text);
  }
  // A count with no share verb beside it stays fast.
  for (const text of ["lunch 20 ringgit 3 people", "dinner 4 pax 120 ringgit", "lunch 30 ringgit for 3 of us", "makan 12 ringgit 2 orang"]) {
    assert.equal(fast(EXPENSES, text).doubt, null, text);
  }
});

test("a time said after a part of the day stays fast when its own am / pm agrees, and goes to EXTRACT when it conflicts", () => {
  for (const text of [
    "dinner last night 8 pm 40 ringgit",
    "breakfast this morning 8 am 6 ringgit",
    "this morning 8 am coffee 5 ringgit",
    "lunch this afternoon 1 pm 12 ringgit",
    "makan malam 8 pm 30 ringgit",
    "grab this morning 7 am 15 ringgit",
    "supper last night 1 am 15 ringgit",
    "dinner tonight 20:00 40 ringgit",
  ]) {
    assert.equal(fast(EXPENSES, text).doubt, null, text);
  }
  for (const text of [
    // The half of the day came from a Malay part of the day after the number, or was not said.
    "tengahari 12 malam 15 ringgit",
    "pagi 5 tengahari 12 malam 15 ringgit",
    // An am / pm that conflicts with the part of the day before it.
    "grab this morning 8 pm 15 ringgit",
    "dinner last night 8 am 40 ringgit",
    "lunch this afternoon 9 am 12 ringgit",
    "makan malam 12 pm 30 ringgit",
  ]) {
    assert.equal(fast(EXPENSES, text).doubt, "a time of day said after another", text);
  }
});

test("a price said before 'tengahari' stays the amount: only midday hours read as a time", () => {
  for (const [text, amount] of [
    ["nasi campur 8 tengahari tadi", 8],
    ["nasi campur 7 tengahari", 7],
    ["makan 9 tengahari", 9],
    ["nasi ayam 10 tengahari", 10],
    ["roti 6 tengahari", 6],
  ] as const) {
    const r = fast(EXPENSES, text);
    assert.equal(r.built.data.amount, amount, text);
    assert.deepEqual(r.parsed.candidates.filter((c) => c.role === "datetime"), [], text);
  }
});

test("one of a unit after a measure said with its unit, beside another number, goes to EXTRACT; alone it stays fast", () => {
  for (const text of [
    "water 2 bottles 500 ml a bottle",
    "water 500 ml a bottle, 2 bottles",
    "drank 2 cups coffee 200 ml a cup",
    "water 250 ml a glass 2 glasses",
    "3 glasses water 250 ml a glass",
  ]) {
    assert.equal(fast(DRINKS, text).doubt, "a price or value per unit", text);
  }
  for (const text of ["2 litres a day", "water 500 ml", "water 500 ml 2 glasses"]) {
    const r = fast(DRINKS, text);
    assert.equal(r.reason, null, text);
    assert.equal(r.doubt, null, text);
  }
});

test("a count said with a Malay classifier from the one shared list stays fast", () => {
  for (const text of [
    "susu 2 kotak 10 ringgit",
    "mee 2 mangkuk 16 ringgit",
    "nasi 2 pinggan 14 ringgit",
    "sayur 2 ikat 4 ringgit",
    "roti 2 paket 6 ringgit",
    "telur 2 papan 30 ringgit",
    "beras 1 karung 30 ringgit",
  ]) {
    const r = fast(EXPENSES, text);
    assert.equal(r.reason, null, text);
    assert.equal(r.doubt, null, text);
  }
  for (const word of ["kotak", "mangkuk", "pinggan", "ikat", "paket", "papan", "karung", "biji", "cups", "packet"]) assert.ok(CLASSIFIER_WORDS.has(word), word);
  for (const word of ["sekotak", "semangkuk", "sepinggan", "seikat", "sepaket", "sepapan", "sekarung"]) assert.ok(isShareWord(word), word);
});

test("one and a half is a number, not a list", () => {
  assert.equal(fast(WORKOUTS, "ran one and a half hours").several, null);
});

test("LLM when the table has two text fields and more than a name is left ('Jeff owes me … invoice')", () => {
  const r = fast(INVOICES, "Jeff owes me 1000 ringgit for the logo invoice");
  assert.equal(r.several, null);
  assert.equal(r.reason, "several text fields");
});

test("LLM when the leftover words are a rambling sentence, not an item name", () => {
  const r = fast(EXPENSES, "so basically I went to the mall with my sister and we bought a new watch for her birthday 300 ringgit");
  assert.ok(r.several || r.reason === "long text", `got several=${r.several} reason=${r.reason}`);
  const s = fast(EXPENSES, "I bought a really nice new leather watch strap for my old watch at the mall 300 ringgit");
  assert.equal(s.several, null);
  assert.equal(s.reason, "long text");
});

test("LLM when the table has two money fields and an amount was said (target vs saved)", () => {
  const goals: RecordTable = { key: "c4", requiredFieldKeys: [], fields: [field("goal_name", "Goal", "text"), field("target_amount", "Target", "currency"), field("current_saved", "Saved", "currency")] };
  assert.equal(fast(goals, "bicycle 30 ringgit").reason, "several money fields");
});

test("LLM when two dates were said and Jev did not pick one", () => {
  const r = fast(INVOICES, "sent yesterday, due tomorrow, 500");
  assert.equal(r.reason, "ambiguous date");
});

test("LLM when nothing at all was filled (only a defaulted date)", () => {
  const r = fast(WORKOUTS, "");
  assert.equal(r.reason, "nothing parsed");
});

// ---------- "None of these" rescue ----------

test("rescue: a real table at 0.42 against none 0.58 is held for confirmation, not failed", () => {
  const parsed = parseValues("Jeff owes me 1000 ringgit. Uh, by the invoice P.O.", ctx);
  assert.equal(rescue(0.42, parsed, cfg), true);
});

test("rescue: an utterance with an amount is held even when the best table is low (≥ floor)", () => {
  const parsed = parseValues("30 ringgit for a new chest lawn.", ctx);
  assert.equal(parsed.looksLikeIngest, true);
  assert.equal(rescue(0.08, parsed, cfg), true);
  assert.equal(rescue(0.01, parsed, cfg), false);
});

test("rescue: chit-chat and questions still fail", () => {
  for (const text of ["Thank you.", "Hello, can you hear me?", "What's up?"]) assert.equal(rescue(0.05, parseValues(text, ctx), cfg), false, text);
  assert.equal(rescue(0.1, parseValues("how much did I spend on food this week", ctx), cfg), false);
});

test("routeOutcome: routed when a table wins confidently, held when unsure or rescued, else none", () => {
  const c = { ...cfg, autosave: 0.6 };
  const entry = parseValues("bench press 3 sets 60kg", ctx);
  assert.equal(routeOutcome({ target: true, targetConfidence: 0.9, best: 0.9 }, entry, c), "routed");
  assert.equal(routeOutcome({ target: true, targetConfidence: 0.4, best: 0.4 }, entry, c), "held");
  assert.equal(routeOutcome({ target: false, targetConfidence: 0, best: 0.08 }, entry, c), "held");
  assert.equal(routeOutcome({ target: false, targetConfidence: 0, best: 0 }, entry, c), "none");
  assert.equal(routeOutcome({ target: false, targetConfidence: 0, best: 0.05 }, parseValues("Thank you.", ctx), c), "none");
  // A question is held only when a table was nearly as likely as "none" (rescue with the transcript).
  const question = "how much did I spend on food this week";
  assert.equal(routeOutcome({ target: false, targetConfidence: 0, best: 0.25 }, parseValues(question, ctx), c, question), "none");
});

// Recorded on /apps/money, "bench press 3 sets 60kg" failed as "This did not match any of your apps." because only
// Money's tables were ever asked about; an entry queued in an app deleted before it went out failed as "No app to save
// into yet." although the person had other apps.
test("captureScopes: an in-app entry tries its app first, then every table; a missing app is ignored", () => {
  const tables = [
    { id: "expenses", appId: "money" },
    { id: "bills", appId: "money" },
    { id: "workouts", appId: "gym" },
  ];
  const ids = (scopes: { id: string }[][]) => scopes.map((s) => s.map((c) => c.id));
  assert.deepEqual(ids(captureScopes(tables, "money")), [["expenses", "bills"], ["expenses", "bills", "workouts"]]);
  assert.deepEqual(ids(captureScopes(tables, "deleted-app")), [["expenses", "bills", "workouts"]]);
  assert.deepEqual(ids(captureScopes(tables)), [["expenses", "bills", "workouts"]]);
  assert.deepEqual(ids(captureScopes(tables.slice(0, 2), "money")), [["expenses", "bills"]]);
  assert.deepEqual(captureScopes([], "money"), [[]]);
});

test("tableScores: P(app) × P(table | app), best first", () => {
  const apps = [
    { key: "a0", tables: [{ key: "c0" }, { key: "c1" }] },
    { key: "a1", tables: [{ key: "c2" }] },
  ];
  const ans = (probabilities: Record<string, number>): JevAnswer => ({ choice: Object.keys(probabilities)[0], probabilities, confidence: 0.5 });
  const scores = tableScores(apps, {
    app: ans({ [NONE]: 0.5, a0: 0.4, a1: 0.1 }),
    "table:a0": ans({ c1: 0.75, c0: 0.25, [NONE]: 0 }),
    "table:a1": ans({ c2: 0.9, [NONE]: 0.1 }),
  });
  assert.deepEqual(scores.map((s) => [s.tableKey, s.p]), [["c1", 0.3], ["c0", 0.1], ["c2", 0.09]]);
  assert.deepEqual(tableScores([{ key: "a0", tables: [{ key: "c0" }] }], { "table:a0": ans({ [NONE]: 0.58, c0: 0.42 }) })[0], { appKey: "a0", tableKey: "c0", p: 0.42 });
});

// ---------- Jev questions ----------

function appsOf(): AppCtx[] {
  const apps: AppCtx[] = [];
  COLLECTIONS.forEach((col, i) => {
    let a = apps.find((x) => x.app.id === col.app.id);
    if (!a) apps.push((a = { key: `a${apps.length}`, app: col.app, tables: [] }));
    a.tables.push({ key: `c${i}`, col });
  });
  return apps;
}

test("questions: pick:amount is asked in the same request when several amounts were said, never otherwise", () => {
  const two = buildQuestions(appsOf(), parseValues("parking RM3 for the RM40 dinner", ctx));
  assert.deepEqual(Object.keys(two["pick:amount"].criteria).sort(), ["c0", "c1"]);
  assert.ok(two.route && Object.keys(two).some((k) => k.startsWith("label:")));
  const one = buildQuestions(appsOf(), parseValues("lunch 12 ringgit", ctx));
  assert.equal(one["pick:amount"], undefined);
  assert.equal(buildQuestions(appsOf())["pick:amount"], undefined);
});

test("questions: 'none of these' is narrow: never for a short, verbless statement of a value", () => {
  const q = buildQuestions(appsOf());
  const none = q.route.criteria[NONE] as { not?: string };
  assert.match(none.not ?? "", /states a fact or a value/);
  assert.match(q.route.instructions, /plain statement of a fact or a value/);
});

// ---------- Schema cache ----------

test("schema cache: reused within the TTL, reloaded after it, shared by concurrent callers", async () => {
  let loads = 0;
  let clockMs = 1_000;
  const load = async () => ++loads;
  const now = () => clockMs;
  const tenant = "tenant-cache-1";
  const [a, b] = await Promise.all([cachedSchema(tenant, 30_000, load, now), cachedSchema(tenant, 30_000, load, now)]);
  assert.equal(loads, 1);
  assert.equal(a.value, 1);
  assert.equal(b.hit, true);
  clockMs += 29_000;
  assert.deepEqual(await cachedSchema(tenant, 30_000, load, now), { value: 1, hit: true });
  clockMs += 2_000;
  assert.deepEqual(await cachedSchema(tenant, 30_000, load, now), { value: 2, hit: false });
});

test("schema cache: a write invalidates at once, also a load that was in flight", async () => {
  let loads = 0;
  const tenant = "tenant-cache-2";
  await cachedSchema(tenant, 60_000, async () => ++loads);
  invalidateTenantSchema(tenant);
  assert.deepEqual(await cachedSchema(tenant, 60_000, async () => ++loads), { value: 2, hit: false });
  // A load started before a write must not be kept: the next read loads again.
  let release!: () => void;
  const slow = cachedSchema(tenant, 60_000, () => new Promise<number>((r) => (release = () => r(++loads))), () => Date.now() + 10_000_000);
  invalidateTenantSchema(tenant);
  release();
  assert.equal((await slow).value, 3);
  assert.deepEqual(await cachedSchema(tenant, 60_000, async () => ++loads), { value: 4, hit: false });
  // Other tenants are untouched; TTL 0 turns the cache off.
  assert.equal((await cachedSchema("tenant-cache-3", 0, async () => "x")).hit, false);
  assert.equal((await cachedSchema("tenant-cache-3", 0, async () => "y")).value, "y");
});

test("schema cache: a failed load is not cached", async () => {
  const tenant = "tenant-cache-4";
  await assert.rejects(cachedSchema(tenant, 60_000, async () => Promise.reject(new Error("db down"))));
  assert.deepEqual(await cachedSchema(tenant, 60_000, async () => "ok"), { value: "ok", hit: false });
});

test("items said one sentence each are several items even when only the first price has a currency word", () => {
  const ctx = { today: "2026-10-06", now: "2026-10-06T12:00:00+08:00", timeZone: "Asia/Kuala_Lumpur" };
  const text = "Nasi lemak, five ringgit. Cheesecake, 15.";
  assert.equal(severalItems(text, parseValues(text, ctx)), "values in several sentences");
  // One item with its price and a quantity in the same sentence stays a single item.
  const one = "Lunch 12 ringgit, 2 plates.";
  assert.equal(severalItems(one, parseValues(one, ctx)), null);
});

// ---------- EXTRACT failing: hold a doubted reading, keep a plain one ----------

describe("extractOrHold (EXTRACT mocked to fail)", () => {
  const failing = async (): Promise<never> => {
    throw new Error("extract timed out");
  };
  const reasonsOf = (table: RecordTable, text: string) => {
    const f = fast(table, text);
    return [f.several, f.reason];
  };

  test("a reading sent to EXTRACT for its numbers is held when EXTRACT fails", async () => {
    // "half each": severalItems says "list words", llmReason "a fraction beside money"; the latter holds it.
    for (const text of ["paid school fees twenty twenty six 500", "dinner 80 ringgit, half each", "Ten ringgit nasi lemak and five ringgit coffee."]) {
      const reasons = reasonsOf(EXPENSES, text);
      assert.ok(reasons.some(numericReason), `${text}: ${reasons.join(" / ")}`);
      const out = await extractOrHold(failing, reasons, EXPENSES.fields);
      assert.ok("error" in out);
      assert.equal(out.hold, true, text);
      assert.match(out.error.message, /timed out/);
    }
  });

  test("a reason about text only keeps the fast-path fallback; so does a table without a number field", async () => {
    for (const reason of ["several text fields", "long text", "list words", "missing required", "nothing parsed", "ambiguous date", null]) {
      const out = await extractOrHold(failing, [reason, null], EXPENSES.fields);
      assert.ok("error" in out && out.hold === false, String(reason));
    }
    const notes = [field("title", "Title", "text"), field("body", "Body", "text")];
    assert.equal(holdsOnExtractFailure(["a number said in words that needs reading"], notes), false);
    assert.equal(holdsOnExtractFailure(["ambiguous amount, date"], EXPENSES.fields), true);
    assert.equal(holdsOnExtractFailure([null, "a number said in words that needs reading"], WORKOUTS.fields), true);
    assert.equal(holdsOnExtractFailure(["list words", "several amounts"], WORKOUTS.fields), true);
  });

  test("a numeric doubt holds the entry even when a text reason sent it first ('list words', 'long text')", async () => {
    const texts = [
      "so yesterday I went to the shopping mall with my whole family and bought new shoes for my sister one ninety nine",
      "I bought a really nice pair of running shoes for my sister at the mall one ninety nine",
    ];
    for (const text of texts) {
      const f = fast(EXPENSES, text);
      const first = f.several ?? f.reason;
      assert.ok(first && !numericReason(first), `${text}: first reason ${first}`);
      // The first reason alone would keep the fast path's doubted reading.
      const firstOnly = await extractOrHold(failing, [f.several, f.reason], EXPENSES.fields);
      assert.ok("error" in firstOnly && firstOnly.hold === false, text);
      assert.ok(f.doubt, text);
      const out = await extractOrHold(failing, [f.several, f.reason, f.doubt], EXPENSES.fields);
      assert.ok("error" in out && out.hold === true, text);
    }
  });

  test("a number that went into no field is held when EXTRACT fails; the common entries never reach EXTRACT", async () => {
    for (const [table, text] of UNUSED_NUMBER_PROBES) {
      const f = fast(table, text);
      const out = await extractOrHold(failing, [f.several, f.reason, f.doubt], table.fields);
      assert.ok("error" in out && out.hold === true, text);
    }
    for (const [table, text] of UNUSED_NUMBER_FAST) {
      const f = fast(table, text);
      assert.deepEqual([f.several, f.reason, f.doubt], [null, null, null], text);
    }
  });

  test("a reading that comes back is used as it is, never held", async () => {
    const rows = [{ item: "fees", amount: 500 }];
    const out = await extractOrHold(async () => rows, [null, "a year-like number beside money"], EXPENSES.fields);
    assert.deepEqual(out, { read: rows });
  });
});
