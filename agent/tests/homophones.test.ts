/**
 * Number homophones after speech-to-text (src/lib/ingest/homophones.ts): changed only where a number is the one
 * sensible reading (before a currency, a scale word or a unit of the tenant's own number fields), and never in an
 * ordinary sentence. The contexts are built from varied made-up schemas (money, fitness, garden, reading, inventory,
 * a Korean-won budget), not from any one app.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { numberContext, repairFromPast, repairNumberHomophones, type NumberFieldLike } from "@/lib/ingest/homophones";
import { currencyNames } from "@/lib/ingest/parse";

const money = numberContext([{ type: "text" }, { type: "currency", options: { currency: "MYR" } }]);
const dollars = numberContext([{ type: "currency", options: { currency: "USD" } }]);
const fitness = numberContext([{ type: "number", options: { unit: "kg" } }, { type: "number", options: { unit: "reps" } }, { type: "number", options: { unit: "minutes" } }]);
const pantry = numberContext([{ type: "number", options: { unit: "packs" } }, { type: "number" }]);
const won = numberContext([{ type: "currency", options: { currency: "KRW" } }]);
const textOnly = numberContext([{ type: "text" }, { type: "select" }, { type: "date" }] as NumberFieldLike[]);

const fix = (text: string, ctx = money) => repairNumberHomophones(text, ctx).text;

test("before a currency word: tree / for / to / won / ate become numbers", () => {
  assert.equal(fix("Fried rice tree ringgit"), "Fried rice three ringgit");
  assert.equal(fix("Parking for ringgit"), "Parking four ringgit");
  assert.equal(fix("Tolls to ringgit fifty"), "Tolls two ringgit fifty");
  assert.equal(fix("Snacks ate dollars", dollars), "Snacks eight dollars");
  assert.equal(fix("Stamps won dollar", dollars), "Stamps one dollar");
  assert.equal(fix("Tip too bucks", dollars), "Tip two bucks");
});

test("before a scale word, and tree before a tens word or digits (a price said as 'three fifty')", () => {
  assert.equal(fix("Rent to thousand"), "Rent two thousand");
  assert.equal(fix("Laptop for hundred dollars", dollars), "Laptop four hundred dollars");
  assert.equal(fix("Coffee tree fifty"), "Coffee three fifty");
  assert.equal(fix("Bus fare tree point five"), "Bus fare three point five");
  assert.equal(fix("Bread tree 20"), "Bread three 20");
});

test("after a currency said first: RM tree", () => {
  assert.equal(fix("Lunch RM tree"), "Lunch RM three");
  assert.equal(fix("Lunch rm ate"), "Lunch rm eight");
  assert.equal(fix("Lunch USD tree", dollars), "Lunch USD three");
});

test("never after a currency name said after its number: 'Dollar Tree' stays a store", () => {
  for (const ctx of [money, dollars]) {
    for (const s of [
      "Spent 12 dollars at Dollar Tree",
      "Dollar Tree 12 dollars",
      "Bought snacks at Dollar Tree",
      "Went to Dollar Tree for soap, 5 dollars",
      "Lunch 20 dollars ate at the mall",
      "Ten bucks free shipping",
      "50 ringgit tree planting",
    ]) assert.equal(fix(s, ctx), s, s);
  }
});

test("never before a currency that opens a number said right after it: 'for RM 5' keeps its 'for'", () => {
  // The currency is the amount's own prefix, so the word before it is the ordinary word, not a number.
  const same: [string, ReturnType<typeof numberContext>][] = [
    ["Nasi lemak for RM 5", money],
    ["Sold a tote bag for RM 40", money],
    ["Grab ride to RM 15", money],
    ["Paid for RM5.50 parking", money],
    ["Lunch for MYR 12", money],
    ["Lunch for USD 12", dollars],
    ["Christmas tree USD 50", dollars],
    ["Got free USD 5 credit", dollars],
    ["I won RM 50", money],
    ["Snacks for RM twelve", money],
    ["Snacks for usd twenty", dollars],
    ["Parking for ringgit 5", money],
  ];
  for (const [s, ctx] of same) assert.equal(fix(s, ctx), s, s);
  // The number said after the prefix currency is still repaired; only the word before it is left alone.
  assert.equal(fix("Lunch for RM tree"), "Lunch for RM three");
  // A spoken currency name followed by a number word is the "two ringgit fifty" form: still a number.
  assert.equal(fix("Tolls to ringgit fifty"), "Tolls two ringgit fifty");
  assert.equal(fix("Coffee tree dollars fifty", dollars), "Coffee three dollars fifty");
  // And a currency said last, or before a break, is unchanged by this rule.
  assert.equal(fix("Nasi lemak for RM"), "Nasi lemak four RM");
  assert.equal(fix("Tip tree RM, 5 people"), "Tip three RM, 5 people");
});

test("before a unit of the tenant's own number fields", () => {
  assert.equal(fix("Squats tree kg", fitness), "Squats three kg");
  assert.equal(fix("Bench press for reps", fitness), "Bench press four reps");
  assert.equal(fix("Bought to packs of noodles", pantry), "Bought two packs of noodles");
  assert.equal(fix("Plank tree minutes", fitness), "Plank three minutes");
});

test("case is kept", () => {
  assert.equal(fix("TREE RINGGIT"), "THREE RINGGIT");
  assert.equal(fix("Tree ringgit for parking"), "Three ringgit for parking");
});

test("ordinary sentences are left alone", () => {
  const same = [
    "Planted an apple tree in the garden",
    "Watered the tree for ten minutes",
    "Walked to the office",
    "Paid for lunch with cash",
    "Worked for hours on the report",
    "Went to Grand Central",
    "Free coffee at the office",
    "A free ride to the airport",
    "I won the match",
    "Ate nasi goreng for dinner",
    "Read for 30 minutes",
    "Sent 50 ringgit to Ali",
    "Changed 100 ringgit to dollars",
    "From 5 to 10 reps",
    "Moved it to Expenses",
    "Too tired to run today",
    "the tree ringgit sign",
  ];
  for (const ctx of [money, fitness, dollars, pantry]) for (const s of same) assert.equal(fix(s, ctx), s, s);
});

test("to and for after a verb that takes a target or a pronoun are the preposition of a conversion, never a number", () => {
  for (const s of ["hotel 300 dollars, convert to ringgit", "taxi 20 SGD change it to ringgit", "switch to dollars please", "convert to ringgit", "hotel 300 dollars, to ringgit please"]) assert.equal(fix(s), s, s);
  for (const s of ["convert to kg", "change to kg", "turn them to kg"]) assert.equal(fix(s, fitness), s, s);
  assert.equal(fix("walked to sen"), "walked to sen");
  // An item before the weak word still reads it as the number.
  assert.equal(fix("Parking for ringgit"), "Parking four ringgit");
  assert.equal(fix("Tolls to ringgit fifty and parking 3 ringgit"), "Tolls two ringgit fifty and parking 3 ringgit");
});

test("for and to never change before a time unit, even when it is a field's unit", () => {
  assert.equal(fix("Studied for minutes", fitness), "Studied for minutes");
  assert.equal(fix("Ran to minutes", fitness), "Ran to minutes");
});

test("for and to never change before a currency name that is also an everyday word ('for real', 'to pound')", () => {
  const real = numberContext([{ type: "currency" }], { currency: "BRL", locale: "pt-BR" });
  const pound = numberContext([{ type: "currency" }], { currency: "GBP", locale: "en-GB" });
  assert.equal(fix("Is it for real", real), "Is it for real");
  assert.equal(fix("Need to pound the garlic", pound), "Need to pound the garlic");
  // A strong homophone still reads as the number there, and a plain currency word still takes the weak ones.
  assert.equal(fix("Bread tree pound", pound), "Bread three pound");
  assert.equal(fix("Paid for dollars", dollars), "Paid four dollars");
});

test("the tenant's own currency words come from its locale, not a fixed list", () => {
  const gbp = numberContext([{ type: "currency" }], { currency: "GBP", locale: "en-GB" });
  const myr = numberContext([{ type: "number", options: { unit: "kg" } }], { currency: "MYR", locale: "en-MY" });
  assert.ok(!gbp.currencies.has("ringgit"));
  assert.equal(fix("Bread tree ringgit", gbp), "Bread tree ringgit");
  assert.ok(myr.currencies.has("ringgit") && myr.currencies.has("rm"));
  assert.equal(fix("Bread tree ringgit", myr), "Bread three ringgit");
});

test("a punctuation mark breaks the phrase", () => {
  assert.equal(fix("Saved for. Ringgit later"), "Saved for. Ringgit later");
});

test("off when the tenant has no number or currency field", () => {
  assert.equal(fix("Fried rice tree ringgit", textOnly), "Fried rice tree ringgit");
  assert.equal(textOnly.enabled, false);
});

test("won is the currency for a KRW tenant, never one", () => {
  assert.equal(fix("Bus fare tree won", won), "Bus fare three won");
  assert.equal(fix("Snacks won won", won), "Snacks won won");
});

test("the fixes list says what changed and where", () => {
  const said = "Parking for ringgit and tolls tree ringgit";
  const r = repairNumberHomophones(said, money);
  assert.deepEqual(
    r.fixes.map((f) => [f.from, f.to]),
    [
      ["for", "four"],
      ["tree", "three"],
    ],
  );
  assert.equal(said.slice(r.fixes[1].index, r.fixes[1].index + 4), "tree", "indices are into the text as heard");
  assert.equal(r.text, "Parking four ringgit and tolls three ringgit");
});

test("a money field without its own currency reads in the tenant's, named by Intl when the table of names lacks it", () => {
  // No currency stored on the field: the tenant profile decides (src/lib/ingest/locale.ts), not a built-in default.
  const zloty = numberContext([{ type: "currency" }], { currency: "PLN", locale: "pl-PL" });
  assert.equal(repairNumberHomophones("Bread tree zloty", zloty).text, "Bread three zloty");
  const pounds = numberContext([{ type: "currency" }], { currency: "GBP", locale: "en-GB" });
  assert.equal(repairNumberHomophones("Coffee to pounds", pounds).text, "Coffee two pounds");
  // A field that stores its own currency keeps it whatever the tenant's is.
  const yen = numberContext([{ type: "currency", options: { currency: "JPY" } }], { currency: "GBP" });
  assert.equal(repairNumberHomophones("Tea tree yen", yen).text, "Tea three yen");
});

test("a currency's name in the tenant's locale gives its noun, never its country (Ringgit Malaysia → ringgit)", () => {
  const cases: [string, string, string[], string[]][] = [
    ["ms-MY", "MYR", ["ringgit"], ["malaysia"]],
    ["id-ID", "IDR", ["rupiah"], ["indonesia"]],
    ["ms-BN", "BND", ["dolar"], ["brunei"]],
    ["en-MY", "MYR", ["ringgit", "ringgits"], ["malaysian"]],
    ["es-MX", "MXN", ["peso", "pesos"], ["mexicano", "mexicanos", "mexican"]],
    ["fr-FR", "EUR", ["euro", "euros"], []],
  ];
  for (const [locale, code, has, not] of cases) {
    const words = currencyNames(code, locale);
    for (const w of has) assert.ok(words.includes(w), `${locale} ${code} has ${w}: ${words.join(",")}`);
    for (const w of not) assert.ok(!words.includes(w), `${locale} ${code} never ${w}: ${words.join(",")}`);
    const ctx = numberContext([{ type: "currency" }], { currency: code, locale });
    for (const s of ["Tiket flight to Malaysia RM 500", "Saved for Malaysia", "Trip to Indonesia", "Going to Brunei"]) assert.equal(repairNumberHomophones(s, ctx).text, s, `${locale}: ${s}`);
  }
});

test("fire is five before a currency, a scale word or after a prefix currency; an ordinary fire stays", () => {
  assert.equal(fix("soap and fire ringgit candles"), "soap and five ringgit candles");
  assert.equal(fix("Fire hundred for the deposit"), "Five hundred for the deposit");
  assert.equal(fix("RM fire"), "RM five");
  for (const s of ["Fire drill at the office", "the fire ringgit sign", "fire extinguisher 50 ringgit", "campfire ringgit"]) assert.equal(fix(s), s, s);
});

test("a phrase ending in a homophone reads as the number the person said in that place before", () => {
  const past = ["soto ayam 7", "teh o ais 2"];
  assert.equal(repairFromPast("soto ayam tree", past).text, "soto ayam three");
  assert.equal(repairFromPast("Soto ayam Tree.", past).text, "Soto ayam Three.");
  assert.deepEqual(repairFromPast("soto ayam tree", past).fixes, [{ from: "tree", to: "three", index: 10 }]);
  // Only the same words with a number in that place, only a phrase without a number, only at its end.
  assert.equal(repairFromPast("soto tree", past).text, "soto tree");
  // One shared word in front is not the same phrase.
  assert.equal(repairFromPast("soto tree", ["soto 7"]).text, "soto tree");
  assert.equal(repairFromPast("Baby ate", ["baby 120 ml"]).text, "Baby ate");
  assert.equal(repairFromPast("lemon tree", past).text, "lemon tree");
  assert.equal(repairFromPast("soto ayam tree 5", past).text, "soto ayam tree 5");
  assert.equal(repairFromPast("soto ayam tree", ["soto ayam special"]).text, "soto ayam tree");
  assert.equal(repairFromPast("soto ayam", past).text, "soto ayam");
  // "free" and "fire" at the end of a phrase are the words themselves, whatever was said there before.
  assert.equal(repairFromPast("parking at mall free", ["parking at mall 4"]).text, "parking at mall free");
  assert.equal(repairFromPast("Coffee at work was free", ["coffee at work was 3"]).text, "Coffee at work was free");
  assert.equal(repairFromPast("house on fire", ["house on 5"]).text, "house on fire");
  assert.deepEqual(repairFromPast("parking at mall free", ["parking at mall 4"]).fixes, []);
  // The phrase-end homophones still read: "won" and "ate" as "tree" does.
  assert.equal(repairFromPast("kopi ais won", ["kopi ais 2"]).text, "kopi ais one");
  assert.equal(repairFromPast("nasi lemak ate", ["nasi lemak 6"]).text, "nasi lemak eight");
});

test("a currency word that opens a name is not money for the word before it when another number is the amount", () => {
  assert.equal(fix("went to dollar store spent 12 dollars", dollars), "went to dollar store spent 12 dollars");
  assert.equal(fix("for dollar store 8", dollars), "for dollar store 8");
  assert.equal(fix("tree euro shop items 20 euro", numberContext([{ type: "currency", options: { currency: "EUR" } }])), "tree euro shop items 20 euro");
  // No other number: the homophone is the amount, whatever follows.
  assert.equal(fix("soap and fire ringgit candles"), "soap and five ringgit candles");
  assert.equal(fix("Parking for ringgit"), "Parking four ringgit");
  // A word after the currency that cannot be a noun, or a number: still the amount.
  assert.equal(fix("Tree ringgit for parking, 2 hours"), "Three ringgit for parking, 2 hours");
  assert.equal(fix("Tolls to ringgit fifty and parking 3 ringgit"), "Tolls two ringgit fifty and parking 3 ringgit");
  assert.equal(fix("Lunch RM tree, tea 2 ringgit"), "Lunch RM three, tea 2 ringgit");
  assert.equal(fix("Lunch tree ringgit, tea 2 ringgit"), "Lunch three ringgit, tea 2 ringgit");
});

test("a strong homophone before the currency word is the amount when another amount is said the same way, number then currency then item", () => {
  assert.equal(fix("Ten Ringgit Nasi Lemak and Fire Ringgit Cafe coffee."), "Ten Ringgit Nasi Lemak and Five Ringgit Cafe coffee.");
  assert.equal(fix("Ten ringgit nasi lemak and tree ringgit kopi"), "Ten ringgit nasi lemak and three ringgit kopi");
  assert.equal(fix("12 dollars burger and ate dollars fries", dollars), "12 dollars burger and eight dollars fries");
  // Only the strong ones: a preposition before a name stays ("for ringgit cafe").
  assert.equal(fix("Ten ringgit nasi lemak, for ringgit cafe"), "Ten ringgit nasi lemak, for ringgit cafe");
  // The other amount said after its item is not the same form: the name stays a name.
  assert.equal(fix("tree ringgit shop items 20 ringgit"), "tree ringgit shop items 20 ringgit");
  // The reviewed false repairs stay.
  for (const s of ["went to dollar store spent 12 dollars", "for dollar store 8", "Is it for real"]) assert.equal(fix(s, dollars), s, s);
  for (const s of ["Bought Christmas tree 120 ringgit", "Saved for Malaysia"]) assert.equal(fix(s), s, s);
});
