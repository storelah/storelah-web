/**
 * The capture's model-free parts (src/lib/ingest): the record builder the voice agent uses (agent/router/decide.ts;
 * the web pipeline never builds a row, EXTRACT reads every capture there) for typical utterances in English, Malay and
 * Manglish, the entry's dates, the "none of these" rescue rule, the routing scores, Jev's pick questions, and the
 * per-tenant schema cache. No network, no database.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Field, FieldOptions, FieldType } from "@/lib/db/schema";
import { parseValues } from "@/lib/ingest/parse";
import { APP_TZ, localDate } from "@/lib/ingest/clock";
import { buildRecord, clockAt, ENTRY_TZ, type Clock } from "@/lib/ingest/record";
import { captureScopes, rescue, routeOutcome, tableScores } from "@/lib/ingest/plan";
import { cachedSchema, invalidateTenantSchema } from "@/lib/ingest/schema-cache";
import type { JevAnswer, RecordTable } from "@/lib/ingest/types";
import { buildQuestions, NONE, type AppCtx } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/questions";
import { COLLECTIONS } from "./fixtures/schema";

const clock: Clock = { today: "2026-10-06", now: "2026-10-06T12:00:00+08:00" };
const ctx = { ...clock, timeZone: "Asia/Kuala_Lumpur" };
const cfg = { label: 0.5, pick: 0.6, rescueTable: 0.2, rescueFloor: 0.05 };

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
  return { parsed, built };
}

// ---------- The record builder (voice agent) ----------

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

test("record builder: a time said right before RM<amount> is cut from the item ('Lunch at 1pm RM12')", () => {
  const r = fast(EXPENSES, "Lunch at 1pm RM12", { "label:c0:category": label("food") });
  assert.equal(r.built.data.item, "Lunch");
  assert.equal(r.built.data.amount, 12);
  assert.equal(r.built.data.date, "2026-10-06");
  assert.deepEqual(r.built.unused, []);
});

test("record builder: 'I spent 55 ringgit on KBBQ' fills amount, item, label and today's date", () => {
  const r = fast(EXPENSES, "I spent 55 ringgit on KBBQ.", { "label:c0:category": label("food") });
  assert.deepEqual(r.built.data, { item: "KBBQ", amount: 55, category: "food", payment: null, date: "2026-10-06" });
});

test("record builder (Malay): 'beli barang dapur 45 hinggit semalam' → 45, yesterday", () => {
  const r = fast(EXPENSES, "beli barang dapur 45 hinggit semalam");
  assert.equal(r.built.data.amount, 45);
  assert.equal(r.built.data.date, "2026-10-05");
  assert.equal(r.built.data.item, "barang dapur");
});

test("record builder (Manglish): 'nasi lemak lima ringgit, bayar cash' → the payment label is not left in the item", () => {
  const r = fast(EXPENSES, "nasi lemak lima ringgit, bayar cash", { "label:c0:payment": label("cash"), "label:c0:category": label("food") });
  assert.deepEqual(r.built.data, { item: "nasi lemak", amount: 5, category: "food", payment: "cash", date: "2026-10-06" });
});

test("record builder (Manglish): 'Nasi Lemak. 5 ringgit. Paid cash.' and 'teh tarik dua ringgit lah'", () => {
  const a = fast(EXPENSES, "Nasi Lemak. 5 ringgit. Paid cash.", { "label:c0:payment": label("cash") });
  assert.equal(a.built.data.item, "Nasi Lemak");
  assert.equal(a.built.data.amount, 5);
  const b = fast(EXPENSES, "uh teh tarik dua ringgit lah");
  assert.equal(b.built.data.item, "teh tarik");
  assert.equal(b.built.data.amount, 2);
});

test("record builder: salary into a note-like field, 'gaji 3500 masuk hari ni'", () => {
  const r = fast(INCOME, "gaji 3500 masuk hari ni", { "label:c3:source": label("salary") });
  assert.equal(r.built.data.amount, 3500);
  assert.equal(r.built.data.source, "salary");
  assert.equal(r.built.data.entry_date, "2026-10-06");
});

test("record builder: workout fields named after units take their quantities ('3 sets of 12 reps', '60kg')", () => {
  const r = fast(WORKOUTS, "bench press 3 sets 12 reps 60kg");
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
  // A unit field still never takes a bare number ("run 30" could be minutes or km).
  assert.equal(fast(RUNS, "run 30").built.data.distance, null);
});

test("record builder: several amounts resolved by Jev's confident pick are not ambiguous", () => {
  const text = "parking RM3 for the RM40 dinner";
  const parsed = parseValues(text, ctx);
  const amounts = parsed.candidates.filter((c) => c.role === "amount");
  assert.equal(amounts.length, 2);
  const built = buildRecord(EXPENSES, text, parsed, { "pick:amount": label(amounts[0].key, 0.8) }, cfg, clock);
  assert.equal(built.data.amount, 3);
  assert.deepEqual(built.ambiguous, []);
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

test("'one' then a number after a determiner and a noun never fast-saves the second word: EXTRACT reads it", () => {
  for (const text of ["my lunch one twenty", "my haircut one ten", "the cake one thirty five", "the dinner one sixty", "paid my mechanic one eighty", "gift for my mum one fifty", "shoes for my sister one ninety nine", "my rent one thousand", "gift for my wife one hundred ringgit"]) {
    const r = fast(EXPENSES, text);
    assert.ok(![20, 10, 35, 60, 80, 50, 99, null].includes(r.built.data.amount as number | null), `${text}: ${r.built.data.amount}`);
  }
  assert.equal(fast(EXPENSES, "my rent one thousand").built.data.amount, 1000);
  assert.equal(fast(EXPENSES, "gift for my wife one hundred ringgit").built.data.amount, 100);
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

test("captureScopes: a locked table is never a place to file, inside its app or out", () => {
  const tables = [
    { id: "plan", appId: "money", writePolicy: "locked" as const },
    { id: "spending", appId: "money", writePolicy: "open" as const },
    { id: "workouts", appId: "gym", writePolicy: "open" as const },
  ];
  const ids = (scopes: { id: string }[][]) => scopes.map((s) => s.map((c) => c.id));
  assert.deepEqual(ids(captureScopes(tables, "money")), [["spending"], ["spending", "workouts"]]);
  assert.deepEqual(ids(captureScopes(tables)), [["spending", "workouts"]]);
  // An app whose only table is locked has nothing of its own to try: every open table, once.
  assert.deepEqual(ids(captureScopes([tables[0], tables[2]], "money")), [["workouts"]]);
  assert.deepEqual(captureScopes([tables[0]], "money"), [[]]);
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

test("questions: pick:amount is asked, with `picks`, in the same request when several amounts were said, never otherwise", () => {
  const picks = { picks: true };
  const two = buildQuestions(appsOf(), parseValues("parking RM3 for the RM40 dinner", ctx), {}, picks);
  assert.deepEqual(Object.keys(two["pick:amount"].criteria).sort(), ["c0", "c1"]);
  assert.ok(two.route && Object.keys(two).some((k) => k.startsWith("label:")));
  const one = buildQuestions(appsOf(), parseValues("lunch 12 ringgit", ctx), {}, picks);
  assert.equal(one["pick:amount"], undefined);
  assert.equal(buildQuestions(appsOf(), undefined, {}, picks)["pick:amount"], undefined);
});

test("questions: the web pipeline's DECIDE asks no pick questions (EXTRACT reads every value)", () => {
  const q = buildQuestions(appsOf(), parseValues("parking RM3 for the RM40 dinner on the 3rd and 5th of May", ctx));
  assert.deepEqual(Object.keys(q).filter((k) => k.startsWith("pick:")), []);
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
