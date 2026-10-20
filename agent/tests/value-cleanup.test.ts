/**
 * Value extraction and text cleanup (src/lib/ingest/parse.ts, homophones.ts, names.ts, values.ts): spoken fractions,
 * a day of the month said as an ordinal, number words inside a name, currency names with a qualifier, "the blue one",
 * a homophone where the amount goes, name fields holding the noun phrase, and the model's numbers checked against
 * what was said.
 *
 * The tables are made up for the test and deliberately varied (a herb garden, a savings pot, a corner shop, freelance
 * billing, a to-do list, a reading log, a travel wallet): every rule must hold for any table, not for one app.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Field, FieldOptions, FieldType } from "@/lib/db/schema";
import { parseValues, type ParseContext } from "@/lib/ingest/parse";
import { buildRecord, cleanTextSpan, cleanTextValue, type Clock } from "@/lib/ingest/record";
import type { RecordTable } from "@/lib/ingest/types";
import { numberContext, repairNumberHomophones, repairPhraseEnd } from "@/lib/ingest/homophones";
import { learnedLeads, nameFields, namesPerson, namesThing, nounPhrase } from "@/lib/ingest/names";
import { groundNumbers, keepPlaced, oneTake, polishRows } from "@/lib/ingest/values";
import { extractSystemPrompt } from "@/prompts/PROMPTS-INGEST-DATA/EXTRACT/system";

const clock: Clock = { today: "2026-10-06", now: "2026-10-06T12:00:00+08:00" };
const ctx: ParseContext = { ...clock, timeZone: "Asia/Kuala_Lumpur", currency: "MYR", locale: "en-MY" };
const cfg = { label: 0.5, pick: 0.6 };

let n = 0;
function field(key: string, label: string, type: FieldType, options: FieldOptions = {}): Field {
  return { id: `f${++n}`, tenantId: "t", collectionId: "c", key, label, type, required: false, options, description: "", position: n };
}
const table = (fields: Field[]): RecordTable => ({ key: "c0", requiredFieldKeys: [], fields });

const HERBS = table([field("herb", "Herb", "text"), field("water_ml", "Water", "number", { unit: "ml" }), field("when", "When", "datetime", { defaultNow: true })]);
const POTS = table([field("pot", "Pot", "text"), field("goal", "Goal", "currency"), field("saved", "Saved", "currency")]);
const SHOP = table([field("product", "Product", "text"), field("price", "Price", "currency"), field("sold_on", "Sold on", "date", { defaultNow: true })]);
const BILLING = table([field("client", "Client", "text"), field("job", "Job", "text"), field("fee", "Fee", "currency")]);
const TODO = table([field("task", "Task", "text"), field("due", "Due", "date")]);
const BOOKS = table([field("title", "Book title", "text"), field("pages", "Pages", "number")]);

const cands = (text: string, c: ParseContext = ctx) => parseValues(text, c).candidates.map((x) => ({ role: x.role, value: x.value, ...(x.unit ? { unit: x.unit } : {}) }));
const of = (text: string, role: string, c: ParseContext = ctx) => parseValues(text, c).candidates.filter((x) => x.role === role).map((x) => x.value);
const built = (t: RecordTable, text: string, c: ParseContext = ctx) => buildRecord(t, text, parseValues(text, c), null, cfg, clock).data;

// ---------- spoken fractions ----------

test("a fraction said after the currency, or after the number, adds to the amount (English and Malay)", () => {
  assert.deepEqual(of("tol empat ringgit setengah", "amount"), [4.5]);
  assert.deepEqual(of("laundry seven ringgit half", "amount"), [7.5]);
  assert.deepEqual(of("ice cream 3 dollars and a half", "amount"), [3.5]);
  assert.deepEqual(of("stamps two dollars and a quarter", "amount"), [2.25]);
  assert.deepEqual(of("roti tiga setengah ringgit", "amount"), [3.5]);
  // A fraction that describes the next word is not added: "half price" is a kind of price.
  assert.deepEqual(of("scarf ten ringgit half price", "amount"), [10]);
});

test("quarters are a fraction of the unit said after them, and a quarter past on a clock", () => {
  assert.deepEqual(cands("stretching suku jam"), [{ role: "quantity", value: 0.25, unit: "jam" }]);
  assert.deepEqual(cands("plank tiga suku jam"), [{ role: "quantity", value: 0.75, unit: "jam" }]);
  assert.deepEqual(cands("meditated three quarters of an hour"), [{ role: "quantity", value: 0.75, unit: "hour" }]);
  assert.deepEqual(cands("flour a quarter kilo"), [{ role: "quantity", value: 0.25, unit: "kilo" }]);
  assert.deepEqual(of("class pukul empat suku", "datetime"), ["2026-10-06T16:15:00+08:00"]);
  // A tenant table in minutes takes the quarter hour as 15.
  const YOGA = table([field("pose", "Pose", "text"), field("minutes", "Minutes", "number", { unit: "minutes" })]);
  assert.equal(built(YOGA, "headstand suku jam").minutes, 15);
});

// ---------- a day of the month said as an ordinal ----------

test("an ordinal day after a deadline cue is the next such day, and leaves the task text whole", () => {
  assert.deepEqual(of("renew the passport by the 12th", "date"), ["2026-10-12"]);
  // The 3rd has passed this month: the next one is in November.
  assert.deepEqual(of("call the plumber by the 3rd", "date"), ["2026-11-03"]);
  assert.deepEqual(of("file the claim before the twenty first", "date"), ["2026-10-21"]);
  // A month without that day is skipped.
  assert.deepEqual(of("pay the deposit by the 31st", "date", { ...ctx, today: "2026-11-10" }), ["2026-12-31"]);
  const row = built(TODO, "renew the passport by the 12th");
  assert.equal(row.task, "renew the passport");
  assert.equal(row.due, "2026-10-12");
});

test("an ordinal day said with 'on', 'the' or a month is a date; one that ranks a thing stays in the words", () => {
  assert.deepEqual(of("paid the water bill on the 2nd", "date"), ["2026-10-02"]);
  assert.deepEqual(of("dentist on the fourth of november", "date"), ["2026-11-04"]);
  assert.deepEqual(of("haircut the 5th at 3pm", "date"), ["2026-10-05"]);
  assert.deepEqual(of("bayar yuran 2 haribulan", "date"), ["2026-10-02"]);
  // Ranks: "the 4th shelf", "2nd round" are not dates and not values.
  assert.deepEqual(cands("glue from the 4th shelf RM9"), [{ role: "amount", value: 9, unit: "RM" }]);
  assert.equal(built(SHOP, "glue from the 4th shelf RM9").product, "glue from the 4th shelf");
  assert.deepEqual(cands("2nd round of darts"), []);
});

// ---------- number words inside a name ----------

test("a zero word next to a name is part of the name, not the number 0", () => {
  assert.deepEqual(cands("teh o kosong RM1.90"), [{ role: "amount", value: 1.9, unit: "RM" }]);
  assert.equal(built(SHOP, "teh o kosong RM1.90").product, "teh o kosong");
  assert.equal(built(SHOP, "Pepsi zero 2 ringgit").product, "Pepsi zero");
  assert.equal(built(SHOP, "Pepsi zero 2 ringgit").price, 2);
});

test("a lone number word between name words is part of the name when the amount is said with its currency", () => {
  assert.equal(built(SHOP, "nasi ayam dua pinggan RM14").product, "nasi ayam dua pinggan");
  assert.equal(built(SHOP, "nasi ayam dua pinggan RM14").price, 14);
  // A count right before the price stays a count.
  assert.deepEqual(of("kuih dua RM3", "number"), [2]);
  // Without a currency the number word is the value ("bagel three" is three ringgit or three bagels, not a name).
  assert.deepEqual(of("bagel three", "number"), [3]);
});

test("'one' after a describing word is the pronoun: 'the green one' says no number", () => {
  assert.deepEqual(cands("the green one"), []);
  assert.deepEqual(cands("a smaller one"), []);
  assert.deepEqual(of("one coffee", "number"), [1]);
  assert.deepEqual(of("a hundred and one ringgit", "amount"), [101]);
});

// ---------- a currency named with a qualifier ----------

test("'<N> US dollars', 'Australian dollars', 'US$': the qualifier belongs to the amount, not to the text", () => {
  assert.deepEqual(cands("15 Australian dollars museum ticket"), [{ role: "amount", value: 15, unit: "AUD" }]);
  assert.equal(built(SHOP, "15 Australian dollars museum ticket").product, "museum ticket");
  assert.deepEqual(cands("40 hong kong dollars for dim sum"), [{ role: "amount", value: 40, unit: "HKD" }]);
  assert.equal(built(SHOP, "9 US dollars for a music subscription").product, "music subscription");
  assert.deepEqual(cands("US$12 for cloud storage"), [{ role: "amount", value: 12, unit: "USD" }]);
  assert.equal(built(SHOP, "US$12 for cloud storage").product, "cloud storage");
});

// ---------- a homophone where the amount goes ----------

const money = numberContext([{ type: "text" }, { type: "currency", options: { currency: "MYR" } }]);
const garden = numberContext([{ type: "text" }, { type: "number", options: { unit: "ml" } }]);
const fix = (text: string, c = money) => repairNumberHomophones(text, c).text;

test("a homophone that ends the phrase stays the word in what was heard: only the word after it makes it a number there", () => {
  for (const said of ["Bought Christmas tree", "Planted lemon tree", "Baby ate", "kaya toast tree", "Curry puff tree.", "we ate", "the puppy ate"]) assert.equal(fix(said), said);
  for (const said of ["pear tree"]) assert.equal(fix(said, garden), said);
  // Before a currency word it is still the number.
  assert.equal(fix("laksa ate ringgit, cendol two ringgit"), "laksa eight ringgit, cendol two ringgit");
});

const priced = { money: true, names: true };
const end = (said: string, table: { money: boolean; names: boolean; own?: string[] } = priced) => repairPhraseEnd(said, table).text;

test("phrase end: a bare item name then a strong homophone, in a table that takes a price and a name, is that price", () => {
  assert.equal(end("chicken rice tree"), "chicken rice three");
  assert.equal(end("Kaya toast tree."), "Kaya toast three.");
  assert.equal(end("Lunch today, beef noodle soup won"), "Lunch today, beef noodle soup one");
  assert.equal(end("pad thai ate"), "pad thai eight");
  assert.equal(end("Iced lemon tea tree"), "Iced lemon tea three", "an adjective that is not a verb form opens a name");
});

test("phrase end: never a verb's object, a subject's verb, a lone word, a sentence middle, or a table without a price", () => {
  // The false repairs a phrase-end rule made before: a verb or a determiner in front, a lone word, a pronoun.
  for (const said of ["Bought Christmas tree", "Planted lemon tree", "Decorating the tree", "Baby ate", "we ate", "the puppy ate", "Our team won", "lemon tree", "Christmas tree", "Climbed up the tree"]) {
    assert.equal(end(said), said, said);
  }
  // Another number said, or the homophone inside the sentence: the amount is elsewhere or it is the word.
  for (const said of ["chicken rice tree, teh tarik 2", "two coffees and a cake tree", "chicken rice tree yesterday", "rice tree free"]) assert.equal(end(said), said, said);
  // "free" says a price of nothing; "fire" is not read at the end either.
  for (const said of ["gift wrap free", "camp side fire"]) assert.equal(end(said), said, said);
  // The table: no money field, or no field that names a thing.
  assert.equal(end("chicken rice tree", { money: false, names: true }), "chicken rice tree");
  assert.equal(end("chicken rice tree", { money: true, names: false }), "chicken rice tree");
  // The person's own stored text holds the phrase: a grove log with "Meyer lemon tree" keeps it.
  assert.equal(end("Meyer lemon tree", { ...priced, own: ["Meyer lemon tree", "Fig"] }), "Meyer lemon tree");
  assert.deepEqual(repairPhraseEnd("mango sticky rice tree", priced).fixes, [{ from: "tree", to: "three", index: 18 }]);
});

// ---------- name fields ----------

test("which text fields name a thing or a person, from the field itself", () => {
  assert.equal(namesThing(HERBS.fields[0]), true);
  assert.equal(namesThing(TODO.fields[0]), false);
  assert.equal(namesThing(field("notes", "Notes", "text")), false);
  assert.equal(namesPerson(BILLING.fields[0]), true);
  assert.equal(namesPerson(BILLING.fields[1]), false);
});

test("a name field holds the noun phrase, not the action said about it", () => {
  const herb = HERBS.fields[0];
  assert.equal(nounPhrase("misted the fern", herb), "fern");
  assert.equal(nounPhrase("fed the orchid some fertiliser", herb), "orchid");
  assert.equal(nounPhrase("pruned all the roses", herb), "roses");
  assert.equal(nounPhrase("repotted my aloe into a bigger pot", herb), "aloe");
  assert.equal(nounPhrase("thai basil", herb), "thai basil");
  // A title keeps its article and its prepositions.
  assert.equal(nounPhrase("finished The Little Prince", BOOKS.fields[0]), "The Little Prince");
  assert.equal(nounPhrase("Into the Woods", BOOKS.fields[0]), "Into the Woods");
  // A time phrase is not an object: "rent the whole month" stays.
  assert.equal(nounPhrase("rent the whole month", SHOP.fields[0]), "rent the whole month");
  // A task keeps its verb.
  assert.equal(nounPhrase("submit the grant form", TODO.fields[0]), "submit the grant form");
});

test("a field that holds what to do keeps its verb: its description, its label, or a table that measures nothing", () => {
  const described = (key: string, label: string, description: string): Field => ({ ...field(key, label, "text"), description });
  // A job described as what needs doing, beside the thing it is done to and its cost.
  const UPKEEP = [described("thing", "Thing", "The thing looked after"), described("job", "Job", "What needs doing"), field("due", "Due", "date"), field("cost", "Cost", "currency")];
  assert.equal(namesThing(UPKEEP[1]), false);
  assert.equal(nameFields(UPKEEP, [{ thing: "car", job: "replace the brake pads" }])[0].job, "replace the brake pads");
  // A reminder is what to do.
  const REMIND = [field("reminder", "Reminder", "text"), field("when", "When", "datetime")];
  assert.equal(nameFields(REMIND, [{ reminder: "renew the passport" }])[0].reminder, "renew the passport");
  // A title in a table that measures nothing is the entry itself.
  const NOTES = [field("title", "Title", "text"), field("due", "Due", "date")];
  for (const v of ["call the plumber tomorrow", "finish the report for Ali"]) assert.equal(nameFields(NOTES, [{ title: v }])[0].title, v);
  // The person's own entries decide: stored as said, the action stays even where the table measures something.
  const LOG = [field("title", "Title", "text"), field("minutes", "Minutes", "number")];
  assert.equal(nameFields(LOG, [{ title: "call the bank" }], [], [{ title: "email the landlord" }])[0].title, "call the bank");
  // Written with a capital (a form, the model's own rows), they are still actions; a title is not.
  const JOBS = [field("item", "Item", "text"), field("cost", "Cost", "currency")];
  assert.equal(nameFields(JOBS, [{ item: "Fix the gate" }], [], [{ item: "Fix the fence" }, { item: "Paint the wall" }])[0].item, "Fix the gate");
  assert.equal(nameFields(JOBS, [{ item: "fix the gate" }], [], [{ item: "fix the fence" }])[0].item, "fix the gate");
  assert.equal(nameFields(JOBS, [{ item: "bought the gate" }], [], [{ item: "Read The Hobbit" }])[0].item, "gate");
  // Stored cut, they teach the cut even in a table that measures nothing.
  const cutBefore = [{ transcript: "visited the museum", rows: [{ title: "museum" }] }];
  assert.equal(nameFields(NOTES, [{ title: "toured the castle" }], cutBefore)[0].title, "castle");
});

test("one past entry is not a habit: a word said once in front of a value is not learned", () => {
  const once = [{ transcript: "iced latte 14", rows: [{ product: "latte" }] }];
  assert.deepEqual([...learnedLeads("product", once)], []);
  assert.equal(nameFields(SHOP.fields, [{ product: "iced chocolate" }], once)[0].product, "iced chocolate");
});

test("a person field holds the person's name", () => {
  const client = BILLING.fields[0];
  assert.equal(nounPhrase("Mei Ling owes me for the poster", client), "Mei Ling");
  assert.equal(nounPhrase("Paid Rahim", client), "Rahim");
  assert.equal(nounPhrase("mei ling owes me", client, { values: ["Mei Ling"] }), "mei ling");
  // Cut only before what is said about the person; a brand and its noun, or a multi-word name, is the whole name.
  assert.equal(nounPhrase("Grab food", client), "Grab food");
  assert.equal(nounPhrase("Shell station", client), "Shell station");
  assert.equal(nounPhrase("Tan Ah Kow", client), "Tan Ah Kow");
  assert.equal(nounPhrase("Jeff paid 50", client), "Jeff");
  assert.equal(nounPhrase("Ali booked the hall", client), "Ali");
  assert.equal(nounPhrase("Siti wants the logo redone", client), "Siti");
  assert.equal(nounPhrase("Ah Kow dah bayar", client), "Ah Kow");
});

test("the words a person always says before a value are learned from their own past entries", () => {
  const said = [
    { transcript: "siram pokok serai 300ml", rows: [{ herb: "pokok serai" }] },
    { transcript: "siram daun kari", rows: [{ herb: "daun kari" }] },
  ];
  assert.deepEqual([...learnedLeads("herb", said)], ["siram"]);
  const rows = nameFields(HERBS.fields, [{ herb: "siram pokok kunyit", water_ml: 200 }], said);
  assert.equal(rows[0].herb, "pokok kunyit");
  // Without that history the words are left as said.
  assert.equal(nameFields(HERBS.fields, [{ herb: "siram pokok kunyit" }])[0].herb, "siram pokok kunyit");
  // A lead cut leaves no determiner in front of the name.
  const misted = [{ transcript: "misted the fern", rows: [{ herb: "fern" }] }];
  assert.equal(nameFields(HERBS.fields, [{ herb: "misted all the orchids" }], misted)[0].herb, "orchids");
});

test("a first word the entry says right after a determiner is the thing named, not a verb", () => {
  const herb = HERBS.fields[0];
  // The record builder cut "gave the" already: "orchid" opens the value, and the entry says "the orchid".
  assert.equal(nounPhrase("orchid some fertiliser", herb, { transcript: "gave the orchid some fertiliser, about 50ml" }), "orchid");
  assert.equal(nameFields(HERBS.fields, [{ herb: "orchid some fertiliser" }], [], [], "gave the orchid some fertiliser")[0].herb, "orchid");
  // Said as a verb (no determiner before it), it is still cut as one.
  assert.equal(nounPhrase("misted the fern", herb, { transcript: "misted the fern" }), "fern");
  // A name with no determiner after its first word is left whole.
  assert.equal(nounPhrase("thai basil with lime", herb, { transcript: "bought a thai basil with lime" }), "thai basil with lime");
});

test("a hedge goes with its value, a reminder's preamble is not the task, punctuation alone names nothing", () => {
  const span = (t: string) => cleanTextSpan(t, parseValues(t, ctx));
  assert.equal(span("misted the fern, about 200ml"), "misted the fern");
  assert.equal(span("candle almost twenty ringgit"), "candle");
  assert.equal(span("don't forget to renew the parking permit tomorrow"), "renew the parking permit");
  assert.equal(span("jangan lupa hantar borang esok"), "hantar borang");
  assert.equal(span("To-"), "");
  assert.equal(cleanTextValue("Don't forget to renew the parking permit"), "renew the parking permit");
  assert.equal(cleanTextValue("remind me to call the plumber"), "call the plumber");
  assert.equal(cleanTextValue("-"), "");
  // "about" inside a name, away from a value, stays.
  assert.equal(span("book about birds 12 ringgit"), "book about birds");
});

// ---------- the model's numbers checked against what was said ----------

test("a number the entry never said is not copied from the person's earlier rows", () => {
  const t = "add twenty to the bike pot";
  const past = [{ pot: "bike", goal: 800, saved: 120 }];
  const out = groundNumbers(POTS.fields, [{ pot: "bike", goal: 800, saved: 20 }], parseValues(t, ctx), past);
  assert.deepEqual(out.rows, [{ pot: "bike", goal: null, saved: 20 }]);
  assert.deepEqual(out.fixes, [{ field: "goal", from: 800, to: null, why: "copied" }]);
  // Said in another unit is still said: 1.5 litres is 1500 ml, whatever the earlier rows hold.
  const w = "gave the mint 1.5 litres";
  assert.deepEqual(groundNumbers(HERBS.fields, [{ herb: "mint", water_ml: 1500 }], parseValues(w, ctx), [{ water_ml: 1500 }]).rows, [{ herb: "mint", water_ml: 1500 }]);
  // A number nobody had before is the model's own reading and is kept.
  assert.deepEqual(groundNumbers(POTS.fields, [{ pot: "bike", goal: 950 }], parseValues("bike pot", ctx), past).rows, [{ pot: "bike", goal: 950 }]);
  // A count said in words the parser does not read is said, whatever the earlier rows hold.
  const FRUIT = table([field("item", "Item", "text"), field("qty", "Qty", "number"), field("price", "Price", "currency")]);
  const before = [{ item: "mango", qty: 2, price: 4 }, { item: "eggs", qty: 6, price: 7 }];
  for (const [t, qty] of [["bought a couple of mangoes for RM5", 2], ["a pair of socks RM12", 2], ["half a dozen eggs RM7", 6]] as const) {
    const out = groundNumbers(FRUIT.fields, [{ item: "x", qty, price: Number(/\d+/.exec(t)![0]) }], parseValues(t, ctx), before, t);
    assert.equal(out.rows[0].qty, qty, t);
  }
  // The count word names its count only: a price nobody said is still a copy ("double espresso" says no price).
  const CAFE = table([field("drink", "Drink", "text"), field("price", "Price", "currency")]);
  const espresso = "double espresso";
  const copied = groundNumbers(CAFE.fields, [{ drink: "double espresso", price: 9 }], parseValues(espresso, ctx), [{ drink: "latte", price: 9 }], espresso);
  assert.equal(copied.rows[0].price, null);
  assert.deepEqual(copied.fixes, [{ field: "price", from: 9, to: null, why: "copied" }]);
  // A count field holding a number other than the one the word names is still checked.
  const six = "a couple of eggs";
  assert.equal(groundNumbers(FRUIT.fields, [{ item: "eggs", qty: 6 }], parseValues(six, ctx), before, six).rows[0].qty, null);
  // The count the word names is kept.
  const eggs = "a couple of eggs";
  assert.equal(groundNumbers(FRUIT.fields, [{ item: "eggs", qty: 2 }], parseValues(eggs, ctx), before, eggs).rows[0].qty, 2);
});

test("polishRows checks copies only against the numbers the model was shown", () => {
  const FRUIT = table([field("item", "Item", "text"), field("qty", "Qty", "number"), field("price", "Price", "currency")]);
  const t = "mangoes RM5";
  // The newest rows reach EXTRACT without their numbers: a value they hold cannot have been copied from them.
  const recent = [{ item: "mango", qty: 3, price: 4 }];
  assert.equal(polishRows(t, parseValues(t, ctx), FRUIT.fields, [{ item: "mangoes", qty: 3, price: 5 }], { recent })[0].qty, 3);
  // A similar entry's number it said was shown, and is not this entry's.
  assert.equal(polishRows(t, parseValues(t, ctx), FRUIT.fields, [{ item: "mangoes", qty: 3, price: 5 }], { recent, shown: [{ item: "mango", qty: 3, price: 4 }] })[0].qty, null);
});

test("two numbers said apart are never one decimal; the later one is the item's", () => {
  const t = "Thirty one ringgit soap, six ringgit, and candles, nine.";
  const parsed = parseValues(t, ctx);
  const out = groundNumbers(SHOP.fields, [{ product: "soap", price: 31.06 }, { product: "candles", price: 9 }], parsed);
  assert.deepEqual(out.rows.map((r) => r.price), [6, 9]);
  // A price said as one ("twelve fifty") is one parsed value and is left alone.
  const one = "candle twelve fifty ringgit";
  assert.deepEqual(groundNumbers(SHOP.fields, [{ product: "candle", price: 12.5 }], parseValues(one, ctx)).rows[0].price, 12.5);
  // Fused as tenths ("thirty one … six" read as 31.6) is the same mistake.
  const tenths = groundNumbers(SHOP.fields, [{ product: "soap", price: 31.6 }, { product: "candles", price: 9 }], parsed);
  assert.deepEqual(tenths.rows.map((r) => r.price), [6, 9]);
  assert.equal(tenths.fixes[0].why, "fused");
});

test("a decimal written after a comma is one number: read in the tenant's locale, and never unfused", () => {
  const at = (locale: string, currency: string): ParseContext => ({ ...ctx, locale, currency });
  const STOCK = table([field("item", "Item", "text"), field("qty", "Quantity", "number", { unit: "kg" })]);
  const cases: [string, ParseContext, RecordTable, Record<string, unknown>, string, number][] = [
    ["Kartoffeln 3,5 kg", at("de-DE", "EUR"), STOCK, { item: "Kartoffeln", qty: 3.5 }, "qty", 3.5],
    ["Kaffee 2,5 Euro", at("de-DE", "EUR"), SHOP, { product: "Kaffee", price: 2.5 }, "price", 2.5],
    ["kopi 2,50 €", at("id-ID", "EUR"), SHOP, { product: "kopi", price: 2.5 }, "price", 2.5],
    ["Miete 1.234,50 €", at("de-DE", "EUR"), SHOP, { product: "Miete", price: 1234.5 }, "price", 1234.5],
    // The point is that locale's thousands group: dot groups of three with no comma after are one whole number.
    ["kopi Rp25.000", at("id-ID", "IDR"), SHOP, { product: "kopi", price: 25000 }, "price", 25000],
    ["Kaffee 12.500 Euro", at("de-DE", "EUR"), SHOP, { product: "Kaffee", price: 12500 }, "price", 12500],
    ["sewa 1.250.000 rupiah", at("id-ID", "IDR"), SHOP, { product: "sewa", price: 1250000 }, "price", 1250000],
  ];
  for (const [text, c, t, row, key, v] of cases) {
    const p = parseValues(text, c);
    assert.ok(p.candidates.some((x) => x.value === v), `${text}: parsed as one number`);
    // And a parser told another locale (the tenant's profile not adopted yet) still never makes it the later digits.
    for (const q of [p, parseValues(text, ctx)]) {
      const g = groundNumbers(t.fields, [row], q, [], text);
      assert.equal(g.rows[0][key], v, text);
      assert.deepEqual(g.fixes, [], text);
    }
  }
  // A point locale reads the comma as thousands, as before; three digits after a comma stay thousands everywhere.
  assert.deepEqual(of("rent 1,234 ringgit", "amount"), [1234]);
  assert.deepEqual(of("Miete 1,500 Euro", "amount", at("de-DE", "EUR")), [1500]);
  assert.deepEqual(of("Miete 12.5 Euro", "amount", at("de-DE", "EUR")), [12.5]);
  // The fast path builds the whole amount, not a thousandth of it.
  assert.equal(built(SHOP, "kopi Rp25.000", at("id-ID", "IDR")).price, 25000);
  assert.equal(built(SHOP, "Kaffee 12.500 Euro", at("de-DE", "EUR")).price, 12500);
  // Two numbers said apart with a space after the comma are still two.
  const apart = "Kaffee 22 Euro, 5 Euro";
  assert.equal(groundNumbers(SHOP.fields, [{ product: "Kaffee", price: 22.5 }], parseValues(apart, at("de-DE", "EUR")), [], apart).rows[0].price, 5);
});

test("a fraction nobody said is not added to a said number", () => {
  const t = "candle 14 and a mug 2";
  const out = groundNumbers(SHOP.fields, [{ product: "candle", price: 14.5 }, { product: "mug", price: 2 }], parseValues(t, ctx), [], t);
  assert.deepEqual(out.rows.map((r) => r.price), [14, 2]);
  assert.deepEqual(out.fixes, [{ field: "price", from: 14.5, to: 14, why: "fraction" }]);
  // Said with its fraction, it is kept.
  const half = "candle 14 and a half";
  assert.equal(groundNumbers(SHOP.fields, [{ product: "candle", price: 14.5 }], parseValues(half, ctx)).rows[0].price, 14.5);
  // A decimal the parser read apart ("one point five", "1 1/2") is the model's to read.
  for (const t of ["candle one point five", "candle 1 1/2"]) {
    assert.equal(groundNumbers(SHOP.fields, [{ product: "candle", price: 1.5 }], parseValues(t, ctx), [], t).rows[0].price, 1.5, t);
  }
  // A fraction said after the number and its unit, or before the unit, is said however the parser read it: as its own
  // value ("and a half", "three quarter"), as a date ("1/2") or not at all ("½", "and a quarter").
  const STUDY = table([field("subject", "Subject", "text"), field("hours", "Hours", "number", { unit: "h" })]);
  const STOCK = table([field("item", "Item", "text"), field("qty", "Quantity", "number")]);
  const saidFractions: [RecordTable, string, Record<string, unknown>[], string, number][] = [
    [STUDY, "maths 2 hours and a half, physics 1 hour", [{ subject: "maths", hours: 2.5 }, { subject: "physics", hours: 1 }], "hours", 2.5],
    [STOCK, "chicken 1 kilo and a half", [{ item: "chicken", qty: 1.5 }], "qty", 1.5],
    [STUDY, "worked six and three quarter hours", [{ subject: "work", hours: 6.75 }], "hours", 6.75],
    [STOCK, "used 1 and 1/2 cups", [{ item: "flour", qty: 1.5 }], "qty", 1.5],
    [STOCK, "sugar 2 and ½ cups", [{ item: "sugar", qty: 2.5 }], "qty", 2.5],
    [STOCK, "rice 2 kg and a quarter", [{ item: "rice", qty: 2.25 }], "qty", 2.25],
    [STOCK, "jogged 1 jam setengah", [{ item: "jog", qty: 1.5 }], "qty", 1.5],
  ];
  for (const [t, text, rows, key, v] of saidFractions) {
    const p = parseValues(text, ctx);
    const g = groundNumbers(t.fields, rows, p, [], text);
    assert.equal(g.rows[0][key], v, text);
    assert.deepEqual(g.fixes, [], text);
    assert.equal(polishRows(text, p, t.fields, rows)[0][key], v, text);
  }
  // A whole part another row already holds as said is not taken twice.
  const both = "candle 14 and mug 14";
  assert.deepEqual(groundNumbers(SHOP.fields, [{ product: "candle", price: 14 }, { product: "mug", price: 14.5 }], parseValues(both, ctx)).rows.map((r) => r.price), [14, 14.5]);
});

test("a compound measure said in two units is the model's one decimal, not a fraction nobody said", () => {
  const STUDY = table([field("subject", "Subject", "text"), field("notes", "Notes", "text"), field("hours", "Hours", "number", { unit: "h" })]);
  const WALKS = table([field("route", "Route", "text"), field("km", "Distance", "number", { unit: "km" })]);
  const BABY = table([field("weight", "Weight", "number", { unit: "kg" })]);
  const cases: [RecordTable, string, string, number][] = [
    [STUDY, "studied maths for 2 hours 30 minutes", "hours", 2.5],
    [STUDY, "ran 1 hour 30 minutes", "hours", 1.5],
    [STUDY, "read 2 hours and 15 minutes", "hours", 2.25],
    [WALKS, "walked 2 km 500 m", "km", 2.5],
    [BABY, "baby weighs 3 kg 200 g", "weight", 3.2],
  ];
  for (const [t, text, key, v] of cases) {
    const out = groundNumbers(t.fields, [{ [key]: v }], parseValues(text, ctx), [], text);
    assert.equal(out.rows[0][key], v, text);
    assert.deepEqual(out.fixes, [], text);
  }
  // Two prices said apart are still not one decimal, and an item between two numbers is not a smaller unit.
  const t = "candle 14 and a mug 2";
  assert.deepEqual(groundNumbers(SHOP.fields, [{ product: "candle", price: 14.5 }, { product: "mug", price: 2 }], parseValues(t, ctx), [], t).rows.map((r) => r.price), [14, 2]);
});

test("one take said again is read once; a number said twice or two things named alike are not a repeat", () => {
  assert.equal(oneTake("Soap ten, soap ten,"), "Soap ten");
  assert.equal(oneTake("Paid 300 today. Paid 300 today."), "Paid 300 today");
  assert.equal(oneTake("ten ten"), "ten ten");
  assert.equal(oneTake("a candle and a candle"), "a candle and a candle");
  assert.equal(oneTake("soap ten, soap ten, soap ten"), "soap ten");
  assert.equal(oneTake("soap ten soap"), "soap ten soap");
});

test("the value the record builder placed is kept when the model's one row dropped every number", () => {
  const t = "put thirty into the camera pot";
  const fast = built(POTS, t);
  // Of a goal and what was saved, an amount said on its own is what was saved.
  assert.equal(fast.saved, 30);
  assert.equal(fast.goal, null);
  assert.deepEqual(keepPlaced(POTS.fields, [{ pot: "camera", goal: null, saved: null }], fast), [{ pot: "camera", goal: null, saved: 30 }]);
  // A row with a number of its own, or several rows, are the model's reading.
  assert.deepEqual(keepPlaced(POTS.fields, [{ pot: "camera", goal: 500, saved: null }], fast), [{ pot: "camera", goal: 500, saved: null }]);
  const two = [{ pot: "camera", goal: null, saved: null }, { pot: "bike", goal: null, saved: null }];
  assert.deepEqual(keepPlaced(POTS.fields, two, fast), two);
});

test("polishRows applies the name and number checks to the model's rows", () => {
  const t = "uh watered the rosemary, about 250ml";
  const out = polishRows(t, parseValues(t, ctx), HERBS.fields, [{ herb: "watered the rosemary", water_ml: 250, when: null }]);
  assert.equal(out[0].herb, "rosemary");
  const j = "put thirty into the camera pot";
  const rows = polishRows(j, parseValues(j, ctx), POTS.fields, [{ pot: "camera", goal: 2000, saved: 450 }], { shown: [{ pot: "camera", goal: 2000, saved: 450 }] });
  assert.deepEqual(rows, [{ pot: "camera", goal: null, saved: null }]);
});

test("the EXTRACT prompt states the value rules for any table", () => {
  const prompt = extractSystemPrompt(clock.now, { timeZone: "Asia/Kuala_Lumpur", currency: "MYR", currencyName: "Malaysian ringgits", monthFirst: false });
  assert.match(prompt, /never join them into one decimal/);
  assert.match(prompt, /spoken fraction adds to the number before it/);
  assert.match(prompt, /holds only the noun phrase that names it/);
  assert.match(prompt, /ordinal .* is a date/);
  assert.match(prompt, /never take a value from the earlier entries/);
});

// ---------- one reading for the fast path and the LLM; no value nobody said ----------

test("the fast path builds the phrase-end reading: '<item> tree' is the item at 3, in any priced table", () => {
  const EXPENSES = table([field("item", "Item", "text"), field("amount", "Amount", "currency"), field("date", "Date", "date", { defaultNow: true })]);
  const cases: [RecordTable, string, string, string, number][] = [
    [EXPENSES, "chicken rice tree", "item", "chicken rice", 3],
    [EXPENSES, "mee goreng mamak ate", "item", "mee goreng mamak", 8],
    [SHOP, "nasi kandar ayam ate", "product", "nasi kandar ayam", 8],
    [SHOP, "Iced lemon tea tree.", "product", "Iced lemon tea", 3],
  ];
  for (const [t, said, name, item, amount] of cases) {
    const read = repairPhraseEnd(said, priced).text;
    const data = built(t, read);
    const money = t.fields.find((f) => f.type === "currency")!.key;
    assert.equal(data[money], amount, said);
    assert.equal(nameFields(t.fields, [data], [], [], read)[0][name], item, said);
  }
  // The narrow conditions hold for the fast path too: a verb first, the person's own text, no money field.
  for (const said of ["Bought Christmas tree", "Planted lemon tree"]) assert.equal(built(SHOP, repairPhraseEnd(said, priced).text).price ?? null, null, said);
  assert.equal(built(SHOP, repairPhraseEnd("dwarf lemon tree", { ...priced, own: ["dwarf lemon tree"] }).text).price ?? null, null);
  assert.equal(repairPhraseEnd("chicken rice tree", { money: false, names: true }).text, "chicken rice tree");
});

test("tree before an amount of its own is the tree: 'Bought Christmas tree 120 ringgit' keeps its item", () => {
  for (const said of ["Bought Christmas tree 120 ringgit", "lemon tree 20 ringgit", "Christmas tree 85, lights 20", "olive tree 45 dollars", "Bought Christmas tree 120"]) {
    assert.equal(fix(said), said, said);
  }
  // Two digits that can be the cents of "three <cents>", with nothing else said, are still the price.
  assert.equal(fix("Bread tree 20"), "Bread three 20");
  assert.equal(fix("Coffee tree fifty five"), "Coffee three fifty five");
  // The sentence already has its amount: a tens word after tree is the next word, not cents.
  assert.equal(fix("apple tree fifty ringgit, pot 12 ringgit"), "apple tree fifty ringgit, pot 12 ringgit");
  // The item keeps its tree (a leading verb may or may not be cut by the name rules).
  for (const [said, item, price] of [["Bought Christmas tree 120 ringgit", "Christmas tree", 120], ["Bought a bonsai tree 85 ringgit", "bonsai tree", 85]] as const) {
    const read = fix(said);
    const data = built(SHOP, read);
    assert.equal(data.price, price, said);
    assert.match(String(nameFields(SHOP.fields, [data], [], [], read)[0].product), new RegExp(`(?:^|\\s)${item}$`, "i"), said);
  }
});

test("a running total of a shown balance becomes the amount said; nothing else the model worked out is touched", () => {
  const JARS = table([field("jar", "Jar", "text"), field("amount", "Amount", "currency"), field("date", "Date", "date", { defaultNow: true })]);
  const GOALS = table([field("goal", "Goal", "text"), field("target", "Target", "currency"), field("added", "Added", "currency")]);
  const FUND = table([field("fund", "Fund", "text"), field("deposit", "Deposit", "currency"), field("note", "Note", "text")]);
  // The model added the said amount to (or took it from) the balance an earlier row it was shown holds.
  const cases: [RecordTable, string, Record<string, unknown>, string, number, Record<string, unknown>][] = [
    [JARS, "put fifty into the holiday jar", { jar: "holiday", amount: 1250 }, "amount", 50, { jar: "holiday", amount: 1200 }],
    [JARS, "added 30 ringgit to the rainy day jar", { jar: "rainy day", amount: 530 }, "amount", 30, { jar: "rainy day", amount: 500 }],
    [JARS, "took 100 out of the holiday jar", { jar: "holiday", amount: 1100 }, "amount", 100, { jar: "holiday", amount: 1200 }],
    [GOALS, "put twenty five into the bike goal", { goal: "bike", added: 325 }, "added", 25, { goal: "bike", added: 300 }],
    [FUND, "deposit 200 into the emergency fund", { fund: "emergency", deposit: 4200 }, "deposit", 200, { fund: "emergency", deposit: 4000 }],
  ];
  for (const [t, said, row, key, v, before] of cases) {
    const g = groundNumbers(t.fields, [row], parseValues(said, ctx), [before], said);
    assert.equal(g.rows[0][key], v, said);
    assert.deepEqual(g.fixes, [{ field: key, from: row[key], to: v, why: "unsaid" }], said);
    // Shown to EXTRACT with its numbers, or a newest row (DECIDE sees its numbers): either is a balance the model had.
    assert.equal(polishRows(said, parseValues(said, ctx), t.fields, [row], { shown: [before] })[0][key], v, said);
    assert.equal(polishRows(said, parseValues(said, ctx), t.fields, [row], { recent: [before] })[0][key], v, said);
    // No earlier row holds a balance it fits: the model's value is kept.
    assert.equal(polishRows(said, parseValues(said, ctx), t.fields, [row])[0][key], row[key], said);
  }
  // Two said amounts that could each be it: the model's value is kept, nothing is guessed.
  const two = "moved 40 from the trip jar and 60 from the gift jar";
  assert.equal(groundNumbers(JARS.fields, [{ jar: "trip", amount: 1100 }], parseValues(two, ctx), [{ amount: 1060 }, { amount: 1040 }], two).rows[0].amount, 1100);
  // The entry's own arithmetic is the model's, even when an earlier row happens to hold one of its numbers.
  const SALARY = table([field("what", "What", "text"), field("amount", "Amount", "currency")]);
  const net = "salary 5000 minus 500";
  assert.equal(groundNumbers(SALARY.fields, [{ what: "salary", amount: 4500 }], parseValues(net, ctx), [{ amount: 5000 }], net).rows[0].amount, 4500);
  // The past-rows protection still comes first: the jar's old target the model copied is null.
  const t = "add twenty to the bike pot";
  assert.deepEqual(groundNumbers(POTS.fields, [{ pot: "bike", goal: 800, saved: 20 }], parseValues(t, ctx), [{ pot: "bike", goal: 800, saved: 120 }], t).rows[0], { pot: "bike", goal: null, saved: 20 });
});

test("a value the model worked out from the entry is kept: unit conversions, sums, differences, percentages, durations", () => {
  const LEAVE = table([field("what", "What", "text"), field("days", "Days", "number")]);
  const WEIGHT = table([field("note", "Note", "text"), field("kg", "Weight lost", "number", { unit: "kg" })]);
  const FAST = table([field("what", "What", "text"), field("hours", "Hours", "number", { unit: "h" })]);
  const RUNS = table([field("run", "Run", "text"), field("km", "Distance", "number", { unit: "km" })]);
  const MONEY = table([field("what", "What", "text"), field("amount", "Amount", "currency")]);
  const SLEEP = table([field("what", "What", "text"), field("hours", "Hours slept", "number")]);
  const BOOK = table([field("book", "Book", "text"), field("pages", "Pages read", "number")]);
  const cases: [RecordTable, string, Record<string, unknown>, string, Record<string, unknown>[]][] = [
    [LEAVE, "holiday 2 weeks", { what: "holiday", days: 14 }, "days", [{ days: 5 }, { days: 3 }]],
    [WEIGHT, "lost 5 lbs", { note: "lost", kg: 2.27 }, "kg", [{ kg: 1 }, { kg: 0.5 }]],
    [FAST, "fasted 1 day", { what: "fasted", hours: 24 }, "hours", [{ hours: 16 }, { hours: 18 }]],
    [RUNS, "ran 5 miles", { run: "ran", km: 8.05 }, "km", [{ km: 10 }, { km: 5 }]],
    [MONEY, "rent one point two k", { what: "rent", amount: 1200 }, "amount", [{ amount: 1150 }, { amount: 300 }]],
    [MONEY, "salary 5000 minus 500", { what: "salary", amount: 4500 }, "amount", [{ amount: 4800 }, { amount: 200 }]],
    [MONEY, "lunch RM 12 and tip 10 percent", { what: "lunch", amount: 13.2 }, "amount", [{ amount: 15 }, { amount: 8.5 }]],
    [SLEEP, "slept from 11 to 7", { what: "slept", hours: 8 }, "hours", [{ hours: 6 }, { hours: 7.5 }]],
    [BOOK, "pages 10 to 45", { book: "book", pages: 35 }, "pages", [{ pages: 20 }, { pages: 12 }]],
  ];
  for (const [t, said, row, key, before] of cases) {
    const parsed = parseValues(said, ctx);
    const g = groundNumbers(t.fields, [row], parsed, before, said);
    assert.equal(g.rows[0][key], row[key], said);
    assert.deepEqual(g.fixes, [], said);
    assert.equal(polishRows(said, parsed, t.fields, [row], { shown: before, recent: before })[0][key], row[key], said);
    assert.equal(polishRows(said, parsed, t.fields, [row])[0][key], row[key], said);
  }
  // Worked out from what was said is kept as before: a per-item split, a k × N total, the total of the amounts said, a count word.
  const BOOKSHOP = table([field("item", "Item", "text"), field("qty", "Qty", "number"), field("price", "Price", "currency")]);
  const kept: [RecordTable, string, Record<string, unknown>, string][] = [
    [BOOKSHOP, "3 notebooks for 30 ringgit", { item: "notebooks", qty: 3, price: 10 }, "price"],
    [BOOKSHOP, "4 pens at 2.50 each", { item: "pens", qty: 4, price: 10 }, "price"],
    [SHOP, "cake 12 ringgit and candles 3 ringgit", { product: "cake and candles", price: 15 }, "price"],
    [BOOKSHOP, "a couple of mangoes for 10 ringgit", { item: "mangoes", qty: 2, price: 5 }, "price"],
  ];
  for (const [t, said, row, key] of kept) assert.equal(groundNumbers(t.fields, [row], parseValues(said, ctx), [], said).rows[0][key], row[key], said);
});
