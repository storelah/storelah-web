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
import { buildRecord, type Clock } from "@/lib/ingest/record";
import type { RecordTable } from "@/lib/ingest/types";
import { numberContext, repairNumberHomophones } from "@/lib/ingest/homophones";
import { learnedLeads, nameFields, namesPerson, namesThing, nounPhrase } from "@/lib/ingest/names";
import { groundNumbers, polishRows } from "@/lib/ingest/values";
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

test("'tree' / 'ate' at the end of a phrase that names something and says no number is its amount", () => {
  assert.equal(fix("kaya toast tree"), "kaya toast three");
  assert.equal(fix("Curry puff tree."), "Curry puff three.");
  assert.equal(fix("laksa ate, cendol two ringgit"), "laksa eight, cendol two ringgit");
  // A verb or a noun there: after a pronoun or a determined noun, or with a number already in the phrase.
  assert.equal(fix("we ate"), "we ate");
  assert.equal(fix("the puppy ate"), "the puppy ate");
  assert.equal(fix("planted a tree"), "planted a tree");
  assert.equal(fix("toast 5 tree"), "toast 5 tree");
  // No money field: nothing is priced, so the word stays.
  assert.equal(fix("pear tree", garden), "pear tree");
  // The person's own words: a tenant who writes "apple tree" keeps it.
  const own = numberContext([{ type: "text" }, { type: "currency" }], { currency: "MYR" }, ["Apple tree", "Orchard"]);
  assert.equal(fix("apple tree", own), "apple tree");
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

test("a person field holds the person's name", () => {
  const client = BILLING.fields[0];
  assert.equal(nounPhrase("Mei Ling owes me for the poster", client), "Mei Ling");
  assert.equal(nounPhrase("Paid Rahim", client), "Rahim");
  assert.equal(nounPhrase("mei ling owes me", client, { values: ["Mei Ling"] }), "mei ling");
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
});

test("two numbers said apart are never one decimal; the later one is the item's", () => {
  const t = "Thirty one ringgit soap, six ringgit, and candles, nine.";
  const parsed = parseValues(t, ctx);
  const out = groundNumbers(SHOP.fields, [{ product: "soap", price: 31.06 }, { product: "candles", price: 9 }], parsed);
  assert.deepEqual(out.rows.map((r) => r.price), [6, 9]);
  // A price said as one ("twelve fifty") is one parsed value and is left alone.
  const one = "candle twelve fifty ringgit";
  assert.deepEqual(groundNumbers(SHOP.fields, [{ product: "candle", price: 12.5 }], parseValues(one, ctx)).rows[0].price, 12.5);
});

test("polishRows applies the name and number checks to the model's rows", () => {
  const t = "uh watered the rosemary, about 250ml";
  const out = polishRows(t, parseValues(t, ctx), HERBS.fields, [{ herb: "watered the rosemary", water_ml: 250, when: null }]);
  assert.equal(out[0].herb, "rosemary");
  const j = "put thirty into the camera pot";
  const rows = polishRows(j, parseValues(j, ctx), POTS.fields, [{ pot: "camera", goal: 2000, saved: 450 }], { recent: [{ pot: "camera", goal: 2000, saved: 450 }] });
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
