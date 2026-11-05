/**
 * The DECIDE lane's model-free parts, on generic and varied apps (plant care, a client ledger in EUR, a habit tracker,
 * a reading log, a parts inventory): table cards from the schema alone, fill-ability, the fused route (Jev × fill ×
 * memory, with "none of these" no longer vetoing a plain entry), calibration from history, memory helpers, and the
 * questions' wording (one joint routing question, no app- or domain-specific examples). No network, no database.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { listCollections } from "@/lib/apps";
import type { App, Field, FieldOptions, FieldType } from "@/lib/db/schema";
import { BUCKETS, bucketOf, calibrate, curve, emptyTable, isotonic, type CalibrationTable } from "@/lib/ingest/calibration";
import { extractContext, memoryShares, promptValue, shownEntries, summarizeRow, warnOnce, within, type PastEntry } from "@/lib/ingest/memory";
import { parseValues } from "@/lib/ingest/parse";
import { fillability, fuseRoute, isQuestion, NONE_KEY, rescue, tableScores } from "@/lib/ingest/plan";
import { cleanTextSpan } from "@/lib/ingest/record";
import type { JevAnswer } from "@/lib/ingest/types";
import { describeField, tableCard } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/cards";
import { FALLBACK_SYSTEM_PROMPT, fallbackUserPrompt } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/fallback";
import { buildQuestions, decideState, NONE, pastEntriesBlock, type AppCtx } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/questions";

type Col = Awaited<ReturnType<typeof listCollections>>[number];

const ctx = { today: "2026-10-06", now: "2026-10-06T12:00:00+00:00", timeZone: "UTC" };
const fuseCfg = { fillWeight: 1, memoryWeight: 1.5, noneDiscount: 0.35 };
const calCfg = { calibrationMin: 20, calibrationPrior: 8, autosave: 0.6 };

let n = 0;
const id = () => `00000000-0000-4000-9000-${String(++n).padStart(12, "0")}`;
function app(name: string, description = ""): App {
  return { id: id(), tenantId: "t", slug: name.toLowerCase(), name, description, prompt: description, color: null, themed: true, icon: null, iconColor: null, config: null, engineState: null, templateSlug: null, templateRevision: null, clientKey: null, createdAt: new Date(0) };
}
type Spec = [key: string, label: string, type: FieldType, options?: FieldOptions, description?: string];
function col(a: App, label: string, description: string, specs: Spec[]): Col {
  const cid = id();
  const fields: Field[] = specs.map(([key, flabel, type, options = {}, fdesc = ""], i) => ({ id: id(), tenantId: "t", collectionId: cid, key, label: flabel, type, required: false, options, description: fdesc, position: i }));
  return { id: cid, tenantId: "t", appId: a.id, key: label.toLowerCase().replace(/\W+/g, "_"), label, description, dateFieldKey: null, position: 0, recordCount: 0, writePolicy: "open", schemaLocked: false, signedFieldKey: null, createdAt: new Date(0), app: a, fields };
}
const choices = (...xs: string[]) => ({ choices: xs.map((v) => ({ value: v.toLowerCase(), label: v })) });

const garden = app("Garden", "Looking after my plants.");
const ledger = app("Ledger", "What clients owe me.");
const habits = app("Habits");
const reading = app("Reading");
const PLANTS = col(garden, "Watering", "Each time a plant is watered.", [["plant", "Plant", "text"], ["water", "Water", "number", { unit: "litres" }], ["when", "When", "date", { defaultNow: true }]]);
const BILLS = col(ledger, "Charges", "Work billed to a client.", [["client", "Client", "text"], ["fee", "Fee", "currency", { currency: "EUR" }], ["state", "State", "select", choices("Open", "Paid")]]);
const HABIT = col(habits, "Check-ins", "", [["habit", "Habit", "select", choices("Stretch", "Journal", "Walk")], ["kept", "Kept", "boolean"]]);
const LOG = col(reading, "Sessions", "Pages read.", [["book", "Book", "text"], ["pages", "Pages", "number", { unit: "pages" }], ["thoughts", "Thoughts", "text"]]);
const ALL = [PLANTS, BILLS, HABIT, LOG];

function appsOf(cols: Col[]): AppCtx[] {
  const out: AppCtx[] = [];
  cols.forEach((c, i) => {
    let a = out.find((x) => x.app.id === c.app.id);
    if (!a) out.push((a = { key: `a${out.length}`, app: c.app, tables: [] }));
    a.tables.push({ key: `c${i}`, col: c });
  });
  return out;
}

// ---------- Table cards ----------

test("cards: each field by what it holds, with the schema's own currency, unit and choices", () => {
  assert.equal(describeField(BILLS.fields[1]), "a money amount in EUR (Fee)");
  assert.equal(describeField(PLANTS.fields[1]), "a number in litres (Water)");
  assert.equal(describeField(PLANTS.fields[2]), "a date (When; today when not said)");
  assert.equal(describeField(BILLS.fields[2]), "State: one of Open, Paid");
  assert.equal(describeField(HABIT.fields[1]), "yes or no (Kept)");
  assert.equal(describeField(LOG.fields[2]), "a short text (Thoughts)");
  const card = tableCard(BILLS);
  assert.match(card, /^Charges \(Ledger app, What clients owe me\.\): Work billed to a client\. An entry has a short text \(Client\); a money amount in EUR \(Fee\); State: one of Open, Paid\. Its amounts are money owed or paid TO the person by someone else\.$/);
});

test("cards: no currency is invented when the schema stores none, and long choice lists are summarised", () => {
  const a = app("Shop");
  const c = col(a, "Sales", "", [["total", "Total", "currency"], ["size", "Size", "select", choices(...Array.from({ length: 15 }, (_, i) => `S${i}`))]]);
  assert.equal(describeField(c.fields[0]), "a money amount (Total)");
  assert.match(describeField(c.fields[1]), /S11 and 3 more$/);
});

test("cards: made once per schema object (cached with the schema), made afresh for a new load", () => {
  const first = tableCard(PLANTS);
  PLANTS.fields[0].label = "Changed";
  assert.equal(tableCard(PLANTS), first, "same object: the cached card");
  PLANTS.fields[0].label = "Plant";
  const reloaded = { ...PLANTS, fields: PLANTS.fields.map((f, i) => (i === 0 ? { ...f, label: "Species" } : f)) };
  assert.match(tableCard(reloaded), /Species/);
});

// ---------- Fill-ability ----------

const fillOf = (c: Col, text: string) => {
  const parsed = parseValues(text, ctx);
  return fillability(c.fields, parsed, cleanTextSpan(text, parsed));
};

test("fill-ability: a bare number and a few words fit a table with a number or money field and a text field", () => {
  assert.equal(fillOf(BILLS, "Acme three hundred"), 1);
  // Pages counts in a unit: a bare number goes there only partly (the record builder never puts one there).
  assert.equal(fillOf(LOG, "Dune 40"), 0.75);
  assert.equal(fillOf(LOG, "Dune 40 pages"), 1);
  // A table that takes words but no number fits half.
  const words = col(app("Ideas"), "Ideas", "", [["idea", "Idea", "text"]]);
  assert.equal(fillOf(words, "Dune 40"), 0.5);
});

test("fill-ability: a quantity fits a number field in its unit better than one in another unit", () => {
  const a = fillOf(PLANTS, "fern 2 litres");
  const b = fillOf(LOG, "fern 2 litres");
  assert.ok(a !== null && b !== null && a > b, `${a} > ${b}`);
});

test("fill-ability: a quantity fits a unit field only in that same unit, read as the record builder reads it", () => {
  const unitTable = (unit: string) => col(app("Log"), "Entries", "", [["what", "What", "text"], ["amount", "Amount", "number", { unit }]]);
  // A one-letter unit is not a prefix of another unit: metres are not minutes, grams not glasses, litres not laps.
  assert.equal(fillOf(unitTable("m"), "swim 30 minutes"), 0.7);
  assert.equal(fillOf(unitTable("g"), "water 2 glasses"), 0.7);
  assert.equal(fillOf(unitTable("l"), "pool 3 laps"), 0.7);
  // A unit said in another of its names is the same unit.
  assert.equal(fillOf(unitTable("km"), "run 5 kilometres"), 1);
  assert.equal(fillOf(unitTable("kg"), "rice 3 kilos"), 1);
  assert.equal(fillOf(unitTable("minutes"), "swim 30 mins"), 1);
});

test("fill-ability: nothing to fit is neutral (null), not a mismatch", () => {
  assert.equal(fillability(HABIT.fields, { candidates: [], looksLikeIngest: false }, ""), null);
});

// ---------- Fused route ----------

test("fused route: a value-bearing entry that a table can fully take is not vetoed by 'none of these'", () => {
  const text = "Acme three hundred";
  const parsed = parseValues(text, ctx);
  const fill = Object.fromEntries(ALL.map((c, i) => [`c${i}`, fillOf(c, text)]));
  // Jev: none 0.6, the right table 0.3: the shape of the under-confident decisions seen in production.
  const fused = fuseRoute({ jev: { c0: 0.04, c1: 0.3, c2: 0.03, c3: 0.03, [NONE_KEY]: 0.6 }, fill, memory: {}, entryLike: parsed.looksLikeIngest }, fuseCfg);
  assert.equal(Object.keys(fused.probabilities)[0], "c1");
  assert.equal(fused.noneDiscounted, true);
  const sum = Object.values(fused.probabilities).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 0.01);
});

test("fused route: greetings and tests keep 'none of these' (no values, no memory)", () => {
  for (const text of ["hello there", "testing testing", "thank you so much"]) {
    const parsed = parseValues(text, ctx);
    const fill = Object.fromEntries(ALL.map((c, i) => [`c${i}`, fillOf(c, text)]));
    const fused = fuseRoute({ jev: { c0: 0.05, c1: 0.05, c2: 0.05, c3: 0.1, [NONE_KEY]: 0.75 }, fill, memory: {}, entryLike: parsed.looksLikeIngest }, fuseCfg);
    assert.equal(Object.keys(fused.probabilities)[0], NONE_KEY, text);
    assert.equal(fused.noneDiscounted, false, text);
  }
});

test("fused route: a confident 'none' still wins against a value-bearing utterance", () => {
  const fused = fuseRoute({ jev: { c0: 0.02, c1: 0.03, [NONE_KEY]: 0.95 }, fill: { c0: 1, c1: 1 }, memory: {}, entryLike: true }, fuseCfg);
  assert.equal(Object.keys(fused.probabilities)[0], NONE_KEY);
});

test("fused route: the person's own past entries move a close call to the table they used", () => {
  const jev = { c0: 0.4, c1: 0.45, [NONE_KEY]: 0.15 };
  const without = fuseRoute({ jev, fill: { c0: 1, c1: 1 }, memory: {}, entryLike: true }, fuseCfg);
  assert.equal(Object.keys(without.probabilities)[0], "c1");
  const withMemory = fuseRoute({ jev, fill: { c0: 1, c1: 1 }, memory: { c0: 0.6 }, entryLike: true }, fuseCfg);
  assert.equal(Object.keys(withMemory.probabilities)[0], "c0");
});

test("fused route: weights at 0 and discount at 1 reproduce Jev's distribution", () => {
  const jev = { c0: 0.2, c1: 0.3, [NONE_KEY]: 0.5 };
  const fused = fuseRoute({ jev, fill: { c0: 1, c1: 0 }, memory: { c0: 1 }, entryLike: true }, { fillWeight: 0, memoryWeight: 0, noneDiscount: 1 });
  // Memory still discounts none by half its best share; with no memory it is exactly Jev's.
  const plain = fuseRoute({ jev, fill: { c0: 1, c1: 0 }, memory: {}, entryLike: true }, { fillWeight: 0, memoryWeight: 0, noneDiscount: 1 });
  assert.deepEqual(plain.probabilities, { [NONE_KEY]: 0.5, c1: 0.3, c0: 0.2 });
  assert.ok(fused.probabilities[NONE_KEY] < 0.5);
});

test("tableScores: reads the joint route question; the stored app × table shape still works", () => {
  const apps = [{ key: "a0", tables: [{ key: "c0" }, { key: "c1" }] }, { key: "a1", tables: [{ key: "c2" }] }];
  const ans = (probabilities: Record<string, number>): JevAnswer => ({ choice: Object.keys(probabilities)[0], probabilities, confidence: 0.5 });
  assert.deepEqual(tableScores(apps, { route: ans({ c2: 0.5, c0: 0.3, c1: 0.1, [NONE_KEY]: 0.1 }) }).map((s) => [s.tableKey, s.p]), [["c2", 0.5], ["c0", 0.3], ["c1", 0.1]]);
  assert.deepEqual(tableScores(apps, { app: ans({ a0: 0.5, a1: 0.5 }), "table:a0": ans({ c0: 1 }), "table:a1": ans({ c2: 0.4 }) })[0], { appKey: "a0", tableKey: "c0", p: 0.5 });
});

test("rescue: with the joint route giving tables more mass, a question is held only when a table was nearly as likely", () => {
  const cfg = { rescueTable: 0.2, rescueFloor: 0.05 };
  const held = (text: string, best: number) => rescue(best, parseValues(text, ctx), cfg, text);
  assert.equal(isQuestion("what did I read yesterday"), true);
  assert.equal(isQuestion("plant the tulips on Saturday"), false);
  assert.equal(held("what did I read yesterday", 0.35), false);
  assert.equal(held("what did I read yesterday", 0.55), true);
  assert.equal(held("plant the tulips on Saturday", 0.35), true);
  assert.equal(held("hello there", 0.04), false);
});

// ---------- Calibration ----------

function history(observations: [raw: number, right: boolean][]): CalibrationTable {
  const t = emptyTable();
  for (const [raw, ok] of observations) {
    t.n[bucketOf(raw)]++;
    if (ok) t.right[bucketOf(raw)]++;
  }
  return t;
}
const repeat = <T,>(k: number, x: T): T[] => Array.from({ length: k }, () => x);

test("calibration: thin or no history leaves the raw confidence as it is", () => {
  assert.deepEqual(calibrate(0.45, null, calCfg), { raw: 0.45, value: 0.45, n: 0, applied: false });
  assert.equal(calibrate(0.45, history(repeat(5, [0.45, true])), calCfg).value, 0.45);
});

test("calibration: a person whose mid-confidence decisions were nearly always right gets them lifted", () => {
  const t = history([...repeat(30, [0.45, true] as [number, boolean]), ...repeat(2, [0.45, false] as [number, boolean]), ...repeat(20, [0.85, true] as [number, boolean])]);
  const c = calibrate(0.45, t, calCfg);
  assert.equal(c.applied, true);
  assert.ok(c.value > 0.75, `lifted to ${c.value}`);
});

test("calibration: decisions that were often corrected get lowered", () => {
  const t = history([...repeat(15, [0.75, false] as [number, boolean]), ...repeat(10, [0.75, true] as [number, boolean])]);
  const c = calibrate(0.75, t, calCfg);
  assert.ok(c.value < 0.6, `lowered to ${c.value}`);
});

test("calibration: a raw value under the gate crosses it only on its own bucket's evidence, not a neighbour's", () => {
  // Half right just under the gate, always right just over it: interpolation alone would lift 0.57 and 0.58 over 0.6.
  const ok = (raw: number, k: number, right: boolean) => repeat(k, [raw, right] as [number, boolean]);
  const t = history([...ok(0.55, 5, true), ...ok(0.55, 5, false), ...ok(0.65, 30, true), ...ok(0.75, 30, true)]);
  for (const raw of [0.57, 0.58, 0.59]) {
    const c = calibrate(raw, t, calCfg);
    assert.ok(c.value < 0.6, `${raw} -> ${c.value}`);
    assert.ok(c.value >= raw, `${raw} -> ${c.value}`);
  }
  // A bucket whose own held entries were confirmed nearly every time does cross it.
  const confirmed = history([...ok(0.55, 28, true), ...ok(0.55, 1, false), ...ok(0.85, 10, true)]);
  assert.ok(calibrate(0.55, confirmed, calCfg).value >= 0.6);
  // Over the gate already: never held back by the guard.
  assert.ok(calibrate(0.65, t, calCfg).value >= 0.6);
});

test("calibration: the curve is monotone and stays within [0, 1]", () => {
  const t = history([...repeat(20, [0.15, true] as [number, boolean]), ...repeat(20, [0.55, false] as [number, boolean]), ...repeat(20, [0.95, true] as [number, boolean])]);
  const ys = curve(t, 8);
  assert.equal(ys.length, BUCKETS);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] >= ys[i - 1] - 1e-9, `bucket ${i}`);
  for (const raw of [0, 0.01, 0.3, 0.5, 0.99, 1]) {
    const v = calibrate(raw, t, calCfg).value;
    assert.ok(v >= 0 && v <= 1, `${raw} -> ${v}`);
  }
  assert.deepEqual(isotonic([0.2, 0.6, 0.4, 0.8], [1, 1, 1, 1]), [0.2, 0.5, 0.5, 0.8]);
});

// ---------- Memory helpers ----------

const past = (collectionId: string, transcript: string, similarity: number, strong = false, values: Record<string, unknown>[] = []): PastEntry => ({ transcript, collectionId, similarity, strong, values });

test("memory shares: similarity-weighted, confirmed entries count double, plus-one for 'nothing similar'", () => {
  const keyOf = (cid: string) => (cid === PLANTS.id ? "c0" : cid === LOG.id ? "c3" : undefined);
  const shares = memoryShares([past(PLANTS.id, "fern half a litre", 0.8, true), past(LOG.id, "fern book", 0.3), past("unknown", "x", 0.9)], keyOf);
  assert.ok(shares.c0 > shares.c3);
  assert.ok(shares.c0 < 1);
  assert.deepEqual(memoryShares([], keyOf), {});
});

test("memory: rows summarised in the table's own labels; extract context only for that table", () => {
  assert.equal(summarizeRow(BILLS.fields, { client: "Acme", fee: 300, state: null }), 'Client "Acme", Fee 300');
  const similar = [past(BILLS.id, "acme three hundred", 0.7, true, [{ client: "Acme", fee: 300 }]), past(LOG.id, "dune 40", 0.4, false, [{ book: "Dune", pages: 40 }])];
  const context = extractContext(BILLS, similar, new Map([[BILLS.id, [{ client: "Globex", fee: 120 }]]]));
  assert.ok(context);
  assert.match(context, /acme three hundred/);
  assert.match(context, /Globex/);
  assert.doesNotMatch(context, /Dune/);
  assert.match(context, /never copy a value/);
  assert.equal(extractContext(HABIT, similar, new Map()), null);
  // What EXTRACT is shown of a similar entry is its rows without the numbers it did not say; the polish checks these.
  const shown = shownEntries(BILLS, [past(BILLS.id, "acme three hundred", 0.7, true, [{ client: "Acme", fee: 300 }, { client: "Acme", fee: 999 }])]);
  assert.deepEqual(shown, [{ transcript: "acme three hundred", rows: [{ client: "Acme", fee: 300 }, { client: "Acme" }] }]);
  assert.deepEqual(shownEntries(BILLS, similar.slice(1)), []);
});

test("within: a slow read is dropped at the deadline, a failed one becomes the fallback", async () => {
  assert.equal(await within(new Promise((r) => setTimeout(() => r("late"), 200)), 10, "fallback"), "fallback");
  assert.equal(await within(Promise.reject(new Error("db down")), 100, "fallback"), "fallback");
  assert.equal(await within(Promise.resolve("ok"), 0, "fallback"), "ok");
});

// ---------- Questions ----------

test("questions: one joint routing question over every table plus none; no separate app question", () => {
  const q = buildQuestions(appsOf(ALL));
  assert.equal(q.app, undefined);
  assert.equal(Object.keys(q).filter((k) => k.startsWith("table:")).length, 0);
  assert.deepEqual(Object.keys(q.route.criteria), ["c0", "c1", "c2", "c3", NONE]);
  assert.match(String(q.route.criteria.c1), /money amount in EUR/);
  assert.ok(q["label:c1:state"] && q["label:c2:habit"]);
});

test("questions: newest rows and similar past entries become context, only when there are any", () => {
  const similar = [past(BILLS.id, "acme three hundred", 0.7, true, [{ client: "Acme", fee: 300, state: "open" }])];
  const q = buildQuestions(appsOf(ALL), undefined, { recent: new Map([[LOG.id, [{ book: "Dune", pages: 40 }]]]), similar });
  assert.match(String(q.route.criteria.c3), /Latest entries: \{Book "Dune", Pages 40\}/);
  assert.doesNotMatch(String(q.route.criteria.c0), /Latest entries/);
  assert.match(q["label:c1:state"].instructions, /similar past entries in this table had: Open/);
  const block = pastEntriesBlock(appsOf(ALL), similar);
  assert.ok(block);
  assert.match(block, /"acme three hundred" went to Charges \(Ledger app\): Client "Acme", Fee 300.*confirmed by the person/);
  assert.match(decideState("globex 120", block), /New entry to file: """globex 120"""$/);
  assert.equal(decideState("globex 120", null), "globex 120");
  assert.equal(pastEntriesBlock(appsOf(ALL), []), null);
});

test("questions: the fixed wording carries no app-, domain- or locale-specific examples", () => {
  const q = buildQuestions(appsOf([HABIT]), parseValues("10 and 20 on the 3rd and 5th of May", ctx), {}, { picks: true });
  // Everything the prompt itself says, with the person's own schema text taken out.
  const fixed = [
    q.route.instructions,
    JSON.stringify(q.route.criteria[NONE]),
    q["pick:amount"]?.instructions ?? "",
    q["pick:date"]?.instructions ?? "",
    FALLBACK_SYSTEM_PROMPT,
    fallbackUserPrompt("ENTRY", {}),
  ].join(" ");
  for (const word of ["ringgit", "RM", "nasi", "coffee", "gym", "invoice", "Jeff", "owes", "Malay", "Manglish", "lah", "workout", "purchase", "grocer", "Kuala"]) {
    assert.doesNotMatch(fixed, new RegExp(`\\b${word}`, "i"), word);
  }
});

test("memory warnings: each different failure is logged once, a repeat of the same one is not", () => {
  const lines: string[] = [];
  const warn = console.warn;
  console.warn = (msg: string) => void lines.push(msg);
  try {
    const timeout = Object.assign(new Error("x"), { code: "ETIMEDOUT" });
    warnOnce("probe lookup", timeout);
    warnOnce("probe lookup", timeout);
    warnOnce("probe lookup", Object.assign(new Error("y"), { code: "42P01" }));
    warnOnce("probe lookup", new TypeError("z"));
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(lines.map((l) => l.replace(/^.*: /, "")), ["Error:ETIMEDOUT", "Error:42P01", "TypeError"]);
});

test("summarizeRow and promptValue: a place reads as its words in the DECIDE/EXTRACT prompts, never [object Object] or coordinates", () => {
  const fields = [
    { key: "distance", label: "Distance" },
    { key: "where", label: "Where" },
  ];
  const row = { distance: 5, where: { label: "Taman Tasik Titiwangsa", lat: 3.1789, lng: 101.7036 } };
  assert.equal(summarizeRow(fields, row), 'Distance 5, Where "Taman Tasik Titiwangsa"');
  assert.doesNotMatch(summarizeRow(fields, row), /object|3\.17/);
  assert.equal(promptValue({ label: "KLCC Park", said: true }), '"KLCC Park"');
  assert.equal(promptValue("a".repeat(50), 40), JSON.stringify(`${"a".repeat(39)}…`), "long text is cut");
  assert.equal(promptValue(["a", 2]), '"a", 2');
  assert.equal(promptValue(true), "true");
});

test("a place with no name never puts its coordinates in the DECIDE/EXTRACT prompts", async () => {
  const { deviceLocation } = await import("@storelah/shared/location");
  const fields = [
    { key: "distance", label: "Distance" },
    { key: "where", label: "Where" },
  ];
  const row = { distance: 5, where: deviceLocation({ lat: 3.1789, lng: 101.7036 }) };
  const s = summarizeRow(fields, row);
  assert.equal(s, "Distance 5", "the nameless place is left out, not printed as numbers or an empty quote");
  assert.doesNotMatch(s, /\d+\.\d{3,}/);
  assert.equal(promptValue({ label: "3.17890, 101.70360" }), "");
});
