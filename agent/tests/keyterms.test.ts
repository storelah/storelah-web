/**
 * The speech-to-text key terms (src/lib/ingest/keyterms.ts): derived from the tenant's own schema and recent records
 * (names, option labels, currency names and units, then frequent phrases and words), bounded to xAI's limits, cached
 * per tenant with the schema part kept current; and the ordered echo strip that goes with a long term list
 * (src/lib/ingest/vocab-echo.ts). Varied made-up workspaces, no network, no database.
 */
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
const { frequentTerms, forgetKeyterms, KEYTERM_BUDGET, mergeTerms, MIN_RECORDS, peekKeyterms, refreshKeyterms, schemaTerms, termsFromSchema } = await import("@/lib/ingest/keyterms");
type KeytermTable = import("@/lib/ingest/keyterms").KeytermTable;
type KeytermRecord = import("@/lib/ingest/keyterms").KeytermRecord;
const { stripVocabularyEcho } = await import("@/lib/ingest/vocab-echo");

const choices = (...xs: string[]) => ({ choices: xs.map((x) => ({ value: x.toLowerCase().replace(/\s+/g, "_"), label: x })) });

const GARDEN: KeytermTable = {
  id: "g1",
  label: "Plantings",
  app: { name: "Garden Journal" },
  fields: [
    { key: "plant", type: "text" },
    { key: "bed", type: "select", options: choices("North Bed", "Greenhouse") },
    { key: "count", type: "number", options: { unit: "seedlings" } },
    { key: "notes", type: "text" },
  ],
};
const TRAINING: KeytermTable = {
  id: "t1",
  label: "Sessions",
  app: { name: "Training" },
  fields: [
    { key: "exercise", type: "text" },
    { key: "load", type: "number", options: { unit: "kg" } },
    { key: "feel", type: "select", options: choices("Easy", "Hard") },
  ],
};
const SHOP: KeytermTable = {
  id: "s1",
  label: "Sales",
  app: { name: "Market Stall" },
  fields: [
    { key: "buyer", type: "text" },
    { key: "price", type: "currency", options: { currency: "EUR" } },
    { key: "paid", type: "select", options: choices("Cash", "Card") },
  ],
};

afterEach(() => forgetKeyterms());

test("schemaTerms: app and table names, then option labels, then spoken currency names and units", () => {
  const s = schemaTerms([GARDEN, TRAINING, SHOP]);
  assert.deepEqual(s.names, ["Garden Journal", "Training", "Market Stall", "Plantings", "Sessions", "Sales"]);
  assert.deepEqual(s.labels, ["North Bed", "Greenhouse", "Easy", "Hard", "Cash", "Card"]);
  assert.deepEqual(s.units, ["seedlings", "euro"], "short units (kg) and codes (eur) are not hints");
});

test("schemaTerms: a money field without its own currency is named in the tenant's currency (Intl when not listed)", () => {
  const LEDGER: KeytermTable = { id: "l1", label: "Charges", app: { name: "Ledger" }, fields: [{ key: "amount", type: "currency" }] };
  assert.deepEqual(schemaTerms([LEDGER], { currency: "GBP", locale: "en-GB" }).units, ["pound", "quid"]);
  assert.ok(schemaTerms([LEDGER], { currency: "PLN", locale: "en" }).units.some((w) => w.startsWith("zlot")), "a currency CURRENCY_WORDS lacks");
  assert.deepEqual(schemaTerms([SHOP], { currency: "GBP" }).units, ["euro"], "the field's own currency wins");
});

test("frequentTerms: repeated short values as phrases, then words counted once per record", () => {
  const rec = (collectionId: string, data: Record<string, unknown>): KeytermRecord => ({ collectionId, data });
  const records = [
    rec("g1", { plant: "Cherry tomatoes", notes: "staked the cherry plants, watered twice" }),
    rec("g1", { plant: "Cherry tomatoes", notes: "mulched; cherry leaves curling" }),
    rec("g1", { plant: "Basil", notes: "pinched the basil" }),
    rec("g1", { plant: "Basil 2", notes: "the the the the" }),
    rec("t1", { exercise: "Romanian deadlift" }),
    rec("t1", { exercise: "Romanian deadlift" }),
    rec("t1", { exercise: "Greenhouse" }),
    rec("t1", { exercise: "Greenhouse" }),
    rec("s1", { buyer: 42 }),
  ];
  const known = new Set(["greenhouse"]);
  const { phrases, words } = frequentTerms([GARDEN, TRAINING, SHOP], records, known);
  assert.deepEqual(phrases, ["Cherry tomatoes", "Romanian deadlift"], "values with digits, a known label and one-offs are not phrases");
  assert.ok(words.includes("basil") && words.includes("staked") === false);
  assert.ok(!words.includes("cherry") && !words.includes("deadlift"), "words of a phrase already sent are not repeated");
  assert.ok(!words.includes("the") && !words.includes("greenhouse"), "function words and known terms are skipped");
  assert.equal(MIN_RECORDS, 2);
  assert.ok(!words.includes("mulched"), "a word in one record only is not vocabulary");
});

test("mergeTerms: priority order, a budget per group, deduplicated, at most 100", () => {
  const many = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i}`);
  const terms = mergeTerms({ names: many("name", 50), labels: many("label", 50), units: ["euro"], phrases: many("phrase", 30), words: many("word", 60) });
  assert.ok(terms.length <= 100);
  assert.equal(terms.filter((t) => t.startsWith("name")).length, KEYTERM_BUDGET.names);
  assert.equal(terms[0], "name0");
  assert.ok(terms.includes("euro"));
  assert.deepEqual(mergeTerms({ names: ["Sales", "sales", "  Sales "], labels: ["Cash"], units: [] }), ["Sales", "Cash"]);
});

test("refreshKeyterms: schema terms at once, frequent words after the background read, cached per tenant", async () => {
  let reads = 0;
  const load = async () => {
    reads++;
    return [
      { collectionId: "t1", data: { exercise: "Goblet squat" } },
      { collectionId: "t1", data: { exercise: "Goblet squat" } },
    ];
  };
  let now = 1_000;
  assert.equal(peekKeyterms("tenant-a"), null);
  const pending = refreshKeyterms("tenant-a", undefined, [TRAINING], load, () => now);
  assert.deepEqual(peekKeyterms("tenant-a"), termsFromSchema([TRAINING]), "the schema terms are there before the read ends");
  await pending;
  assert.ok(peekKeyterms("tenant-a")!.includes("Goblet squat"));
  await refreshKeyterms("tenant-a", undefined, [TRAINING], load, () => now);
  assert.equal(reads, 1, "fresh: no second read");
  assert.equal(peekKeyterms("tenant-b"), null, "per tenant");

  // A schema change shows in the next hint at once, keeping the frequent words.
  await refreshKeyterms("tenant-a", undefined, [TRAINING, SHOP], load, () => now);
  assert.ok(peekKeyterms("tenant-a")!.includes("Market Stall") && peekKeyterms("tenant-a")!.includes("Goblet squat"));
  assert.equal(reads, 1);

  // Stale: still served, and re-read.
  now += 31 * 60_000;
  await refreshKeyterms("tenant-a", undefined, [TRAINING, SHOP], load, () => now);
  assert.equal(reads, 2);
});

test("refreshKeyterms: a failed read keeps the schema terms and never throws", async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    await refreshKeyterms("tenant-c", undefined, [SHOP], async () => Promise.reject(new Error("db down")));
  } finally {
    console.warn = warn;
  }
  assert.deepEqual(peekKeyterms("tenant-c"), termsFromSchema([SHOP]));
});

test("echo strip (ordered): a run of the key terms in the order sent is removed; the person's own list is not", () => {
  const terms = ["Garden Journal", "Plantings", "North Bed", "Greenhouse", "Cherry tomatoes", "basil", "kale", "chard"];
  assert.equal(stripVocabularyEcho("Garden Journal, Plantings, North Bed, Greenhouse, cherry tomatoes. Planted kale", terms, { minRun: 4, ordered: true }), "Planted kale");
  const own = "Harvested chard, kale, basil and cherry tomatoes";
  assert.equal(stripVocabularyEcho(own, terms, { minRun: 4, ordered: true }), own, "not in the hint's order");
  assert.equal(stripVocabularyEcho("Harvested basil and kale", terms, { minRun: 4, ordered: true }), "Harvested basil and kale");
  // Unordered (names only), as before.
  assert.equal(stripVocabularyEcho("Greenhouse, Plantings, Garden Journal. Watered", ["Garden Journal", "Plantings", "Greenhouse"]), "Watered");
});
