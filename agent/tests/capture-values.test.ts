/**
 * The values a capture saves, made right from context the system has itself (src/lib/ingest/values.ts, parse.ts,
 * record.ts, locale.ts): text without filler, spoken prices, the tenant's currency and date order, "N each" lists,
 * repeated takes, decimals speech-to-text dropped, the same entry sent twice, and the tenant locale profile.
 *
 * The tables are deliberately varied and made up for the test (a plant log, a reading log, a mileage log, a client
 * billing table, a lifting log, a shop till): every rule must hold for any table, not for one app.
 * The database part (adopting a device locale, finding the same entry sent twice) is skipped unless TEST_DATABASE_URL
 * is set (see tenant-isolation.test.ts).
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import type { Field, FieldOptions, FieldType } from "@/lib/db/schema";
import { minorFactor, parseValues, type ParseContext } from "@/lib/ingest/parse";
import { llmReason } from "@/lib/ingest/plan";
import { buildRecord, cleanTextSpan, cleanTextValue, splitParts, type Clock } from "@/lib/ingest/record";
import type { RecordTable } from "@/lib/ingest/types";
import { collapseRepeats, decimalSuspects, polishRows, recoverDecimals, sameEntry, splitEach } from "@/lib/ingest/values";
import { describeFields, fieldOptionsSummary } from "@storelah/shared/registry/fields";
import { currencyForRegion, localeHeaders, localeInZone, monthFirst, normalizeLocale, normalizeTimeZone, profileFromDevice, regionOfTimeZone } from "@storelah/shared/capture/locale";
import { extractSystemPrompt } from "@/prompts/PROMPTS-INGEST-DATA/EXTRACT/system";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
if (url) process.env.DATABASE_URL = url;
process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";

const clock: Clock = { today: "2026-10-06", now: "2026-10-06T12:00:00+08:00" };
const ctx: ParseContext = { ...clock, timeZone: "Asia/Kuala_Lumpur" };
const cfg = { label: 0.5, pick: 0.6 };

let n = 0;
function field(key: string, label: string, type: FieldType, options: FieldOptions = {}): Field {
  return { id: `f${++n}`, tenantId: "t", collectionId: "c", key, label, type, required: false, options, description: "", position: n };
}
const table = (fields: Field[]): RecordTable => ({ key: "c0", requiredFieldKeys: [], fields });

const PLANTS = table([field("plant", "Plant", "text"), field("water_ml", "Water", "number", { unit: "ml" }), field("when", "When", "datetime", { defaultNow: true })]);
const READING = table([field("title", "Title", "text"), field("pages", "Pages", "number"), field("notes", "Notes", "text")]);
const TILL = table([field("product", "Product", "text"), field("price", "Price", "currency"), field("sold_on", "Sold on", "date", { defaultNow: true })]);
const LIFTS = table([field("lift", "Lift", "text"), field("weight", "Weight", "number"), field("reps", "Reps", "number")]);
const BILLING = table([field("client", "Client", "text"), field("hours", "Hours", "number"), field("fee", "Fee", "currency", { currency: "USD" })]);

const vals = (text: string, c: ParseContext = ctx) => parseValues(text, c).candidates.map((x) => ({ role: x.role, value: x.value, unit: x.unit }));
const textOf = (t: RecordTable, text: string, c: ParseContext = ctx) => {
  const built = buildRecord(t, text, parseValues(text, c), null, cfg, clock);
  return built.data[t.fields.find((f) => f.type === "text")!.key];
};

// ---------- clean text ----------

test("filler and discourse words leave the text field, content words stay", () => {
  assert.equal(textOf(TILL, "I said scented candle 12"), "scented candle");
  assert.equal(textOf(TILL, "scented candle just now 12"), "scented candle");
  assert.equal(textOf(PLANTS, "uh I watered the fern 200 ml"), "watered the fern");
  assert.match(String(textOf(READING, "I read 30 pages of Middlemarch")), /^read .*Middlemarch$/);
  assert.equal(textOf(TILL, "um I got a phone case 25 earlier"), "phone case");
  assert.equal(textOf(TILL, "I bought blue paint 30"), "blue paint");
  // A lone leading "I" left by a misheard verb.
  assert.equal(textOf(TILL, "I wool socks 9"), "wool socks");
  // Words that look like fillers inside a name are kept.
  assert.equal(textOf(TILL, "Well water filter 40"), "Well water filter");
  assert.equal(textOf(LIFTS, "deadlift 120 5"), "deadlift");
  // A transaction verb and its article name what happened to the thing, not the thing.
  assert.equal(textOf(TILL, "sold a tote bag 14"), "tote bag");
  assert.equal(textOf(TILL, "pen and notebook 3 each"), "pen and notebook");
});

test("cleanTextValue: the model's text values as a person would type them", () => {
  assert.equal(cleanTextValue("I said scented candle"), "scented candle");
  assert.equal(cleanTextValue("Scented candle just now"), "Scented candle");
  assert.equal(cleanTextValue("um, phone case"), "phone case");
  assert.equal(cleanTextValue("so I had the tasting menu"), "the tasting menu");
  assert.equal(cleanTextValue("Acme Corp"), "Acme Corp");
  assert.equal(cleanTextValue("bought the desk lamp"), "desk lamp");
  assert.equal(cleanTextValue("I"), "I", "never cut down to nothing");
  // A note keeps its sentence and only loses hesitations.
  assert.equal(cleanTextValue("I said uh the second chapter drags", true), "I said the second chapter drags");
});

test("cleanTextValue never cuts a word off a name or title", () => {
  // Discourse words that are also names ("Oh", "So", "Ya", "Okay") stay when they run into the next capitalised word.
  for (const name of ["Oh Seung Min", "Oh So Young", "Ya Ling", "So Ji Sub", "Okay Coffee", "Wang Ya", "Lim Ah", "I Made It Bakery", "I Love Lamps", "And Co"]) {
    assert.equal(cleanTextValue(name), name, name);
  }
  // A speaker verb with a pronoun after it is the content: "made it" is not a preamble.
  assert.equal(cleanTextValue("I made it bakery"), "I made it bakery");
  // The same words as discourse are still cut: lowercase, before a comma or before the pronoun "I".
  assert.equal(cleanTextValue("Oh, Seung Min"), "Seung Min");
  assert.equal(cleanTextValue("So I had the tasting menu"), "the tasting menu");
  assert.equal(cleanTextValue("oh the blue one"), "the blue one");
  assert.equal(cleanTextValue("Fried rice, ya"), "Fried rice");
  assert.equal(cleanTextValue("Okay so the desk lamp"), "the desk lamp");
});

test("the transcript's text span keeps filler-like words inside a name", () => {
  const CONTACTS = table([field("name", "Name", "text"), field("phone", "Phone", "text")]);
  assert.equal(textOf(CONTACTS, "add Ya Ling"), "Ya Ling");
  assert.equal(textOf(CONTACTS, "add So Ji Sub"), "So Ji Sub");
  assert.equal(textOf(CONTACTS, "ok add Ya Ling"), "Ya Ling");
  const t = "add contact Oh Seung Min phone 0123456789";
  assert.deepEqual(polishRows(t, parseValues(t, ctx), CONTACTS.fields, [{ name: "Oh Seung Min", phone: "0123456789" }]), [{ name: "Oh Seung Min", phone: "0123456789" }]);
});

// ---------- numbers ----------

test("spoken prices: two number words in a row are units and hundredths", () => {
  assert.deepEqual(vals("spent fifteen sixty nine on a phone case"), [{ role: "amount", value: 15.69, unit: undefined }]);
  assert.deepEqual(vals("phone case four fifty").map((x) => x.value), [4.5]);
  // Into a money field as one price, as the only value said.
  assert.equal(buildRecord(TILL, "phone case four fifty", parseValues("phone case four fifty", ctx), null, cfg, clock).data.price, 4.5);
  // A unit after it means a quantity, not a price.
  assert.deepEqual(vals("three sets twelve reps").map((x) => [x.role, x.value]), [["quantity", 3], ["quantity", 12]]);
  // Digits are never joined.
  assert.deepEqual(vals("deadlift 120 5").map((x) => x.value), [120, 5]);
});

test("a spoken price is two values for a table with two number fields and no money field", () => {
  const parsed = parseValues("squat sixty twelve", ctx);
  assert.deepEqual(splitParts(LIFTS, parsed).candidates.map((c) => c.value), [60, 12]);
  // Never 60.12 kg: the weight takes 60 and the 12 is left over, which sends the entry to the LLM to place.
  const built = buildRecord(LIFTS, "squat sixty twelve", parsed, null, cfg, clock);
  assert.equal(built.data.weight, 60);
  assert.deepEqual(built.unused?.map((c) => c.value), [12]);
  // A money table keeps it as one price.
  assert.equal(splitParts(TILL, parsed).candidates.length, 1);
});

test("a currency's minor-unit words are hundredths of it: pence, sen, cents, satang", () => {
  const gb: ParseContext = { ...ctx, timeZone: "Europe/London", currency: "GBP", locale: "en-GB" };
  const amount = (t: string, c: ParseContext) => parseValues(t, c).candidates.filter((x) => x.role === "amount").map((x) => x.value);
  assert.deepEqual(amount("2 pounds 50 pence", gb), [2.5]);
  assert.deepEqual(amount("coffee 80 pence", gb), [0.8]);
  assert.deepEqual(amount("coffee 80p", gb), [0.8]);
  assert.deepEqual(amount("£2 50p", gb), [2.5]);
  assert.deepEqual(amount("1 penny sweet", gb), [0.01]);
  // "p" is a unit only written against its digits: never a letter elsewhere.
  assert.deepEqual(amount("page 80 p", gb), []);
  assert.deepEqual(amount("plan p 5", gb), []);
  const my: ParseContext = { ...ctx, currency: "MYR", locale: "en-MY" };
  assert.deepEqual(amount("12 ringgit 50 sen", my), [12.5]);
  assert.deepEqual(amount("coffee 50 cents", my), [0.5]);
  assert.deepEqual(amount("tip 50 satang", { ...ctx, currency: "THB", locale: "th-TH" }), [0.5]);
  assert.equal(minorFactor("GBP"), 100);
  assert.equal(minorFactor("JPY"), 1);
  assert.equal(minorFactor("KWD"), 1000);
});

test("two number words are one price only next to money or into a money field, never a year or a time", () => {
  const ROAD = table([field("item", "Item", "text"), field("cost", "Cost", "currency")]);
  // A year: no value, the words stay.
  assert.deepEqual(vals("road tax twenty twenty six"), []);
  const road = buildRecord(ROAD, "road tax twenty twenty six", parseValues("road tax twenty twenty six", ctx), null, cfg, clock);
  assert.equal(road.data.cost, null);
  assert.match(String(road.data.item), /twenty twenty six/);
  assert.deepEqual(vals("bought it in nineteen ninety"), []);
  assert.deepEqual(vals("born nineteen ninety nine"), []);
  assert.deepEqual(vals("paid road tax for twenty twenty six"), [], "a word that leads a year keeps it a year, money said or not");
  // Said as money (a money verb, a currency): the two words are the price, whole and cents.
  assert.deepEqual(vals("paid nineteen ninety nine"), [{ role: "amount", value: 19.99, unit: undefined }]);
  assert.deepEqual(vals("it cost nineteen fifty"), [{ role: "amount", value: 19.5, unit: undefined }]);
  assert.deepEqual(vals("spent twenty thirty"), [{ role: "amount", value: 20.3, unit: undefined }]);
  // A time said without money, into a table with no money field: never 7.3.
  const SLEEP = table([field("note", "Note", "text"), field("slept", "Slept", "number")]);
  const slept = buildRecord(SLEEP, "slept seven thirty", parseValues("slept seven thirty", ctx), null, cfg, clock);
  assert.notEqual(slept.data.slept, 7.3);
  // Into a money field, or said as money: the price.
  assert.equal(buildRecord(TILL, "coffee seven thirty", parseValues("coffee seven thirty", ctx), null, cfg, clock).data.price, 7.3);
  assert.deepEqual(vals("paid twenty fifty for parking").map((x) => [x.role, x.value]), [["amount", 20.5]]);
  assert.deepEqual(vals("twenty twenty ringgit").map((x) => [x.role, x.value]), [["amount", 20.2]]);
});

test("year-like number words are a price only as the entry's one number, said right against the money", () => {
  const my: ParseContext = { ...ctx, currency: "MYR", locale: "en-MY" };
  const SPEND = table([field("item", "Item", "text"), field("amount", "Amount", "currency"), field("date", "Date", "date", { defaultNow: true })]);
  const build = (t: string) => {
    const parsed = parseValues(t, my);
    const built = buildRecord(SPEND, t, parsed, null, cfg, clock);
    return { parsed, built, reason: llmReason(SPEND, t, parsed, built, { spanWords: 6, noteWords: 25 }) };
  };
  const amounts = (t: string) => parseValues(t, my).candidates.filter((c) => c.role === "amount").map((c) => c.value);
  // Money said elsewhere is not enough: the words stay a year.
  assert.deepEqual(amounts("paid road tax twenty twenty six"), []);
  assert.equal(build("paid road tax twenty twenty six").built.data.amount, null);
  assert.ok(build("paid road tax twenty twenty six").reason, "a held year in a money table: EXTRACT decides");
  // Money said, the year-like words held, nothing in the money field: never saved by the fast path with an empty price.
  for (const t of ["paid the plumber twenty twenty", "bought shoes nineteen ninety", "paid for parking nineteen fifty", "spent on groceries twenty twenty"]) {
    const b = build(t);
    assert.ok(b.parsed.heldYear, `${t}: held as a year`);
    assert.ok(b.reason, `${t}: routed to EXTRACT`);
  }
  // No money word at all, an item and two year-like words: the price may be in them, so the fast path never saves the
  // item with the price left in its words and the amount empty.
  for (const t of ["shirt nineteen ninety nine", "Grab nineteen fifty", "shoes nineteen ninety"]) {
    const b = build(t);
    assert.ok(b.parsed.heldYear, `${t}: held as a year`);
    assert.equal(b.reason, "a year-like number beside money", t);
  }
  // A held year in a table with no money field stays in the words, the fast path keeps it.
  const BORN = table([field("name", "Name", "text"), field("note", "Note", "text")]);
  const bp = parseValues("cat born nineteen ninety", my);
  const bb = buildRecord(BORN, "cat born nineteen ninety", bp, null, cfg, clock);
  assert.ok(bp.heldYear);
  assert.notEqual(llmReason(BORN, "cat born nineteen ninety", bp, bb, { spanWords: 6, noteWords: 25 }), "a year-like number beside money");
  // Beside another number the year is never the price, and which one is the price is left to EXTRACT.
  for (const [t, real] of [["paid school fees twenty twenty six 500", 500], ["bayar yuran twenty twenty six 500", 500], ["bought a twenty twenty calendar paid 15", 15]] as const) {
    assert.deepEqual(amounts(t), [real], t);
    const b = build(t);
    assert.equal(b.built.data.amount, real, t);
    assert.ok(b.reason, `${t}: routed to EXTRACT`);
  }
  // "paid nineteen ninety nine for 2 tickets": the 2 is not saved as the price by the fast path.
  assert.ok(build("paid nineteen ninety nine for 2 tickets").reason);
  // Right against the money and the only number: the price.
  assert.deepEqual(amounts("paid nineteen ninety nine"), [19.99]);
  assert.deepEqual(amounts("it cost nineteen fifty"), [19.5]);
  assert.deepEqual(amounts("spent twenty thirty"), [20.3]);
  assert.deepEqual(amounts("nineteen ninety nine ringgit"), [19.99]);
  // A two-word price beside a number that went into no field is never saved by the fast path.
  const p = build("paid fifteen sixty nine for 3 cups");
  assert.equal(p.built.data.amount, 15.69);
  assert.equal(p.reason, "a two-word price beside another number");
});

test("a fraction after the currency is part of the price only in the same phrase: a comma or full stop ends it", () => {
  const my: ParseContext = { ...ctx, currency: "MYR", locale: "en-MY" };
  const SPEND = table([field("item", "Item", "text"), field("amount", "Amount", "currency"), field("date", "Date", "date", { defaultNow: true })]);
  const amounts = (t: string) => parseValues(t, my).candidates.filter((c) => c.role === "amount").map((c) => c.value);
  // Said straight after the money: the fraction is the price's.
  assert.deepEqual(amounts("dua ringgit setengah"), [2.5]);
  assert.deepEqual(amounts("RM2 setengah"), [2.5]);
  assert.deepEqual(amounts("nasi lemak five ringgit half"), [5.5]);
  assert.deepEqual(amounts("five ringgit and a half"), [5.5]);
  // After a comma or full stop it says something else (a split, a share): never added, and EXTRACT reads it.
  for (const [t, whole] of [
    ["lunch 30 ringgit, half", 30],
    ["dinner 80 ringgit, half each", 80],
    ["rent 1500 ringgit, half from Ali", 1500],
    ["dinner 60 ringgit. Half is mine", 60],
    ["makan 40 ringgit, separuh je", 40],
    ["lunch RM30, half", 30],
  ] as const) {
    assert.deepEqual(amounts(t), [whole], t);
    const parsed = parseValues(t, my);
    const built = buildRecord(SPEND, t, parsed, null, cfg, clock);
    assert.equal(llmReason(SPEND, t, parsed, built, { spanWords: 6, noteWords: 25 }), "a fraction beside money", t);
  }
});

test("the tenant's currency: code, symbol and name count as money words", () => {
  const as = (currency: string, locale: string): ParseContext => ({ ...ctx, currency, locale });
  assert.deepEqual(vals("parking £4", as("GBP", "en-GB")), [{ role: "amount", value: 4, unit: "£" }]);
  assert.deepEqual(vals("parking 4 pounds", as("GBP", "en-GB")).map((x) => [x.role, x.value]), [["amount", 4]]);
  assert.deepEqual(vals("museum ticket 12 euros", as("EUR", "fr-FR")).map((x) => [x.role, x.value]), [["amount", 12]]);
  assert.deepEqual(vals("ticket €12", as("EUR", "de-DE")).map((x) => [x.role, x.value]), [["amount", 12]]);
  assert.deepEqual(vals("bus 300 yen", as("JPY", "ja-JP")).map((x) => [x.role, x.value]), [["amount", 300]]);
  assert.deepEqual(vals("kopi Rp 15000", as("IDR", "id-ID")).map((x) => [x.role, x.value]), [["amount", 15000]]);
  assert.deepEqual(vals("taxi 250 rupees", as("INR", "en-IN")).map((x) => [x.role, x.value]), [["amount", 250]]);
  // Everyday names Intl does not know come from the shared table of spoken currency names.
  assert.deepEqual(vals("parking 4 quid", as("GBP", "en-GB")).map((x) => [x.role, x.value]), [["amount", 4]]);
  // The built-in words still count for every tenant.
  assert.deepEqual(vals("lunch 12 ringgit", as("USD", "en-US")).map((x) => [x.role, x.value]), [["amount", 12]]);
  // Without a currency word a bare number stays a number.
  assert.deepEqual(vals("parking 4", as("GBP", "en-GB")).map((x) => x.role), ["number"]);
  // The country in a currency's local name (ms "Ringgit Malaysia", id "Rupiah Indonesia", ms "Dolar Brunei") is never a
  // money word; the noun still is.
  for (const [currency, locale] of [["MYR", "ms-MY"], ["IDR", "id-ID"], ["BND", "ms-BN"], ["MYR", "en-MY"], ["MXN", "es-MX"], ["EUR", "fr-FR"]]) {
    for (const t of ["hadiah 5 Malaysia", "hadiah 5 Indonesia", "hadiah 5 Brunei", "regalo 5 mexicano"]) {
      assert.ok(!vals(t, as(currency, locale)).some((x) => x.role === "amount"), `${locale}: ${t}`);
    }
    const flight = vals("Tiket flight to Malaysia RM 500", as(currency, locale));
    if (currency === "MYR") assert.deepEqual(flight.filter((x) => x.role === "amount").map((x) => x.value), [500], locale);
  }
  assert.deepEqual(vals("nasi 5 ringgit", as("MYR", "ms-MY")).map((x) => [x.role, x.value]), [["amount", 5]]);
  assert.deepEqual(vals("kopi 10 rupiah", as("IDR", "id-ID")).map((x) => [x.role, x.value]), [["amount", 10]]);
  assert.deepEqual(vals("taco 30 pesos", as("MXN", "es-MX")).map((x) => [x.role, x.value]), [["amount", 30]]);
});

test("a decimal-comma locale reads space-grouped thousands as one number, never two numbers said apart", () => {
  const fr: ParseContext = { ...ctx, currency: "EUR", locale: "fr-FR" };
  assert.deepEqual(vals("loyer 1 200,50 euros", fr).map((x) => [x.role, x.value]), [["amount", 1200.5]]);
  assert.deepEqual(vals("loyer 1\u00a0200,50 euros", fr).map((x) => [x.role, x.value]), [["amount", 1200.5]]);
  assert.deepEqual(vals("1\u202f234,50 €", fr).map((x) => [x.role, x.value]), [["amount", 1234.5]]);
  assert.deepEqual(vals("1 234,50 €", fr).map((x) => [x.role, x.value]), [["amount", 1234.5]]);
  assert.deepEqual(vals("loyer 1 234 €", fr).map((x) => [x.role, x.value]), [["amount", 1234]]);
  // Two small numbers said one after the other stay two, and so do groups with no decimal comma or currency sign.
  assert.deepEqual(vals("table 2 3 chaises", fr).map((x) => x.value), [2, 3]);
  assert.deepEqual(vals("lot 4 200 pommes", fr).map((x) => x.value), [4, 200]);
});

test("the tenant's locale decides the order of a numeric date", () => {
  assert.deepEqual(vals("dentist 3/4", { ...ctx, locale: "en-US" }).map((x) => x.value), ["2026-03-04"]);
  assert.deepEqual(vals("dentist 3/4", { ...ctx, locale: "en-GB" }).map((x) => x.value), ["2026-04-03"]);
  assert.deepEqual(vals("dentist 3/4").map((x) => x.value), ["2026-04-03"], "day first without a locale");
});

test("decimal recovery: a spoken whole number far above the person's usual amounts in that field", () => {
  const history = { price: [3.5, 4, 6.2, 8, 9.9, 12, 15, 22, 28, 30] };
  const rows = [{ product: "candle", price: 1569 }];
  assert.deepEqual(decimalSuspects(TILL.fields, rows, "candle 1569"), ["price"]);
  const fixed = recoverDecimals(TILL.fields, rows, "candle 1569", history);
  assert.equal(fixed.rows[0].price, 15.69);
  assert.deepEqual(fixed.fixes, [{ field: "price", from: 1569, to: 15.69 }]);
  // Never: too little history, a field whose amounts are large, a round number, typed separators, "k".
  assert.equal(recoverDecimals(TILL.fields, rows, "candle 1569", { price: [4, 5, 6] }).rows[0].price, 1569);
  assert.equal(recoverDecimals(TILL.fields, rows, "candle 1569", { price: [900, 1200, 1500, 1800, 2100, 2400] }).rows[0].price, 1569);
  assert.equal(recoverDecimals(TILL.fields, [{ price: 1500 }], "candle 1500", history).rows[0].price, 1500);
  assert.equal(recoverDecimals(TILL.fields, [{ price: 1569 }], "candle 1,569", history).rows[0].price, 1569);
  assert.equal(recoverDecimals(TILL.fields, [{ price: 1569 }], "candle 15.69", history).rows[0].price, 1569);
  // The cents reading must itself be usual: 98.76 is not, for a field of 3 to 30.
  assert.equal(recoverDecimals(TILL.fields, [{ price: 9876 }], "candle 9876", history).rows[0].price, 9876);
  // Works on any numeric field, with that field's own history.
  const water = recoverDecimals(PLANTS.fields, [{ plant: "fern", water_ml: 25050 }], "fern 25050", { water_ml: [150, 200, 220, 250, 300, 250] });
  assert.equal(water.rows[0].water_ml, 250.5);
});

// ---------- lists and repeats ----------

test("splitEach: 'X and Y, N each' and 'both N' are one row per item with N", () => {
  const t1 = "scented candle and soap bar, ten each";
  const rows1 = splitEach(t1, parseValues(t1, ctx), TILL.fields, [{ product: "scented candle and soap bar", price: 20 }]);
  assert.deepEqual(rows1.map((r) => [r.product, r.price]), [["scented candle", 10], ["soap bar", 10]]);
  const plants = table([field("plant", "Plant", "text"), field("water", "Water (ml)", "number")]);
  const p2 = parseValues("fern and cactus both 150", ctx);
  assert.deepEqual(splitEach("fern and cactus both 150", p2, plants.fields, [{ plant: "fern and cactus", water: 150 }]).map((r) => [r.plant, r.water]), [["fern", 150], ["cactus", 150]]);
  // Rows that already match keep their names; a k × N value is corrected.
  const t3 = "pen and notebook each 3";
  assert.deepEqual(splitEach(t3, parseValues(t3, ctx), TILL.fields, [{ product: "pen", price: 6 }, { product: "notebook", price: 3 }]).map((r) => r.price), [3, 3]);
  // No list, or no value next to the cue: unchanged.
  const t4 = "two candles 10 each";
  assert.deepEqual(splitEach(t4, parseValues(t4, ctx), TILL.fields, [{ product: "candles", price: 20 }]), [{ product: "candles", price: 20 }]);
  const t5 = "candle and soap 20";
  assert.deepEqual(splitEach(t5, parseValues(t5, ctx), TILL.fields, [{ product: "candle", price: 20 }]), [{ product: "candle", price: 20 }]);
});

test("splitEach: 'with' and 'plus' join a part to its item; never more rows than the model gave unless the count is certain", () => {
  const each = (t: string, rows: Record<string, unknown>[]) => splitEach(t, parseValues(t, ctx), TILL.fields, rows).map((r) => [r.product, r.price]);
  const t1 = "coffee with milk and toast, 5 each";
  assert.deepEqual(each(t1, [{ product: "coffee with milk and toast", price: 10 }]), [["coffee with milk", 5], ["toast", 5]]);
  assert.deepEqual(each(t1, [{ product: "coffee with milk", price: 5 }, { product: "toast", price: 5 }]), [["coffee with milk", 5], ["toast", 5]]);
  const t2 = "nasi lemak with egg and teh tarik, 5 ringgit each";
  const rows2 = each(t2, [{ product: "nasi lemak with egg and teh tarik", price: 10 }]);
  assert.deepEqual(rows2, [["nasi lemak with egg", 5], ["teh tarik", 5]]);
  assert.equal(rows2.reduce((a, r) => a + (r[1] as number), 0), 10);
  const t3 = "toast plus jam and tea, 4 each";
  assert.equal(each(t3, [{ product: "toast plus jam and tea", price: 8 }]).length, 2);
  // Two joining words: one may be inside a name, so the model's two rows stay two.
  const t4 = "mac and cheese and fries, 5 each";
  assert.deepEqual(each(t4, [{ product: "mac and cheese", price: 5 }, { product: "fries", price: 5 }]), [["mac and cheese", 5], ["fries", 5]]);
  assert.deepEqual(each(t4, [{ product: "mac and cheese and fries", price: 5 }]), [["mac and cheese and fries", 5]]);
  // The model's own total says three items: then three.
  assert.equal(each(t4, [{ product: "mac and cheese and fries", price: 15 }]).length, 3);
});

test("collapseRepeats: one take said again is one row; two named things stay two", () => {
  const row = { product: "rent", price: 300 };
  assert.deepEqual(collapseRepeats("Paid 300 today. Paid 300 today. Paid 300 today.", [row, row, row]), [row]);
  assert.deepEqual(collapseRepeats("paid 300 today paid 300 today", [row, row]), [row]);
  assert.deepEqual(collapseRepeats("a candle and a candle", [{ product: "candle" }, { product: "candle" }]).length, 2);
});

test("polishRows cleans the model's text, splits 'each' lists and folds repeats", () => {
  const t = "uh I said pen and notebook three each";
  const out = polishRows(t, parseValues(t, ctx), TILL.fields, [{ product: "I said pen and notebook", price: 6 }]);
  assert.deepEqual(out.map((r) => [r.product, r.price]), [["pen", 3], ["notebook", 3]]);
});

// ---------- amounts said as money that the model left out ----------

const EXPENSES = table([field("item", "Item", "text"), field("cost", "Cost", "currency"), field("on", "On", "date", { defaultNow: true })]);
const amountsOf = (rows: Record<string, unknown>[], key: string) => rows.map((r) => r[key]);
const polish = (t: string, fields: Field[], rows: Record<string, unknown>[]) => polishRows(t, parseValues(t, ctx), fields, rows);

test("polishRows never adds a row: an amount the model left out stays out (visible, fixable), context amounts never become money rows", () => {
  const same = (t: string, rows: Record<string, unknown>[], fields = EXPENSES.fields) => {
    const key = fields.find((f) => f.type === "currency")!.key;
    const out = polish(t, fields, rows);
    assert.equal(out.length, rows.length, t);
    assert.deepEqual(amountsOf(out, key), amountsOf(rows, key), t);
  };
  // Context amounts said with their currency: change, the note paid with, a debt, a habit, an instalment, a discount.
  same("Lunch 12 ringgit, gave 20 ringgit", [{ item: "Lunch", cost: 12 }]);
  same("Coffee 3 dollars, got 7 dollars back", [{ item: "Coffee", cost: 3 }]);
  same("Sofa RM 500, paid RM 100 already", [{ item: "Sofa", cost: 500 }]);
  same("Lunch RM 12. Ali owes me RM 4.", [{ item: "Lunch", cost: 12 }]);
  same("Parking RM 6 today, usually RM 10.", [{ item: "Parking", cost: 6 }]);
  same("Phone RM 2400. Installment RM 200 a month.", [{ item: "Phone", cost: 2400 }]);
  same("Shirt RM 100. Got RM 20 discount.", [{ item: "Shirt", cost: 100 }]);
  same("Coffee RM 8, cake RM 12, paid with a RM 50 note", [{ item: "Coffee", cost: 8 }, { item: "cake", cost: 12 }]);
  // Even a plain list item the model left out is not invented: the person sees two rows and adds the third.
  same("Twenty two ringgit coffee, five ringgit, and chicken rice, ten.", [{ item: "coffee", cost: 22 }, { item: "chicken rice", cost: 10 }]);
  same("Lunch RM 40. Parking RM 12.", [{ item: "Lunch", cost: 40 }]);
  // Rows the model returned with said values are never dropped or changed.
  const rows = [{ item: "Taxi", cost: 12 }, { item: "museum", cost: 20 }, { item: "dinner", cost: 35 }];
  assert.deepEqual(polish("Taxi 12 dollars, museum 20 dollars, dinner 35 dollars", EXPENSES.fields, rows).map((r) => [r.item, r.cost]), rows.map((r) => [r.item, r.cost]));
});

test("splitEach: an item matches the model's row by whole words, never a word inside another", () => {
  const t = "steak and tea and cake 4 dollars each";
  const out = polish(t, EXPENSES.fields, [{ item: "steak", cost: 12, on: "2026-10-01" }, { item: "tea", cost: 4, on: "2026-10-02" }]);
  assert.deepEqual(out.map((r) => [r.item, r.cost, r.on]), [["steak", 4, "2026-10-01"], ["tea", 4, "2026-10-02"], ["cake", 4, "2026-10-01"]]);
  const t2 = "pencil and pen and eraser 2 dollars each";
  const out2 = polish(t2, EXPENSES.fields, [{ item: "pencil", cost: 6, on: "2026-10-01" }, { item: "pen", cost: 2, on: "2026-10-02" }]);
  assert.deepEqual(out2.map((r) => [r.item, r.on]), [["pencil", "2026-10-01"], ["pen", "2026-10-02"], ["eraser", "2026-10-01"]]);
});

test("splitEach: an item matches the model's row in singular or plural", () => {
  const t = "cakes and tea and bun 4 dollars each";
  const out = polish(t, EXPENSES.fields, [{ item: "cake", cost: 12, on: "2026-10-01" }, { item: "tea", cost: 4, on: "2026-10-02" }]);
  assert.deepEqual(out.map((r) => [r.item, r.cost, r.on]), [["cakes", 4, "2026-10-01"], ["tea", 4, "2026-10-02"], ["bun", 4, "2026-10-01"]]);
  const t2 = "cake and tea and bun 4 dollars each";
  const out2 = polish(t2, EXPENSES.fields, [{ item: "tea", cost: 12, on: "2026-10-01" }, { item: "cakes", cost: 4, on: "2026-10-03" }]);
  assert.deepEqual(out2.map((r) => [r.item, r.on]), [["cake", "2026-10-03"], ["tea", "2026-10-01"], ["bun", "2026-10-01"]]);
});

test("splitEach: an item the model read keeps its own date and choices; only an unread item takes the list's", () => {
  const t = "Pens and folders and tape, 3 dollars each";
  const out = polish(t, EXPENSES.fields, [{ item: "Pens", cost: 9, on: "2026-10-01" }, { item: "tape", cost: 3, on: "2026-10-02" }]);
  assert.deepEqual(out.map((r) => [r.item, r.cost, r.on]), [["Pens", 3, "2026-10-01"], ["folders", 3, "2026-10-01"], ["tape", 3, "2026-10-02"]]);
});

test("a reading said after a measurement word is never money and never a row of its own (car, gym, reading)", () => {
  const SERVICE = [field("job", "Job", "text"), field("cost", "Cost", "currency"), field("odometer", "Odometer", "number", { unit: "km" })];
  const SERVICE_NO_ODO = [field("job", "Job", "text"), field("cost", "Cost", "currency")];
  const GYM = [field("session", "Session", "text"), field("fee", "Fee", "currency"), field("bodyweight", "Bodyweight", "number", { unit: "kg" })];
  const BOOKS = [field("title", "Title", "text"), field("price", "Price", "currency"), field("pages", "Pages", "number")];
  // The model split the reading into a money row: it goes to the field its word names, and the extra row goes.
  let t = "engine oil and filter at the workshop RM 230, odometer 46000";
  assert.deepEqual(polish(t, SERVICE, [{ job: "engine oil and filter", cost: 230 }, { job: "odometer", cost: 46000 }]), [{ job: "engine oil and filter", cost: 230, odometer: 46000 }]);
  // Already held by the reading's own field: the duplicate money row goes, nothing is added again.
  assert.deepEqual(polish(t, SERVICE, [{ job: "engine oil and filter", cost: 230, odometer: 46000 }, { job: "odometer", cost: 46000 }]), [{ job: "engine oil and filter", cost: 230, odometer: 46000 }]);
  // No field for it: still not money, and still no row of its own (with or without a value).
  assert.deepEqual(polish(t, SERVICE_NO_ODO, [{ job: "engine oil and filter", cost: 230 }, { job: "odometer", cost: 46000 }]), [{ job: "engine oil and filter", cost: 230 }]);
  assert.deepEqual(polish(t, SERVICE_NO_ODO, [{ job: "engine oil and filter", cost: 230 }, { job: "odometer", cost: null }]), [{ job: "engine oil and filter", cost: 230 }]);
  // A money value nobody said is the amount said with its currency, never the reading.
  assert.deepEqual(polish(t, SERVICE_NO_ODO, [{ job: "engine oil and filter", cost: 46230 }]).map((r) => r.cost), [230]);
  // The model's right reading is kept as it is.
  assert.deepEqual(polish(t, SERVICE, [{ job: "engine oil and filter", cost: 230, odometer: 46000 }]), [{ job: "engine oil and filter", cost: 230, odometer: 46000 }]);
  t = "gym day pass RM 15, bodyweight 72 kg";
  assert.deepEqual(polish(t, GYM, [{ session: "gym day pass", fee: 15 }, { session: "bodyweight", fee: 72 }]), [{ session: "gym day pass", fee: 15, bodyweight: 72 }]);
  t = "Bought Middlemarch for $18, pages 880";
  assert.deepEqual(polish(t, BOOKS, [{ title: "Middlemarch", price: 18 }, { title: "pages", price: 880 }]), [{ title: "Middlemarch", price: 18, pages: 880 }]);
  // A price said without its currency after an item name is still a price.
  t = "nasi lemak RM 10, teh tarik 3";
  assert.deepEqual(polish(t, BOOKS, [{ title: "nasi lemak", price: 10 }, { title: "teh tarik", price: 3 }]).map((r) => r.price), [10, 3]);
});

test("sameEntry: only the identical entry, never a similar one", () => {
  assert.equal(sameEntry("Paid 300 today", "paid 300 today."), true);
  assert.equal(sameEntry("Bench press 60 kg, 10 reps", "bench press 60 kg 10 reps"), true);
  assert.equal(sameEntry("watered the fern 200 ml this morning", "watered the fern uh 200 ml this morning"), true, "a hesitation is not a word");
  assert.equal(sameEntry("Paid 300 today", "Paid 300 today. Paid 300 today."), false);
  assert.equal(sameEntry("drank a glass of water", "drank a glass of water just now"), false);
  assert.equal(sameEntry("coffee 5", "coffee 6"), false);
  assert.equal(sameEntry("", ""), false);
});

// ---------- locale profile ----------

test("device locale: normalised, and the currency follows the time zone's region, else the locale's", () => {
  assert.equal(normalizeLocale("en_us"), "en-US");
  assert.equal(normalizeLocale("not a locale!"), null);
  assert.equal(normalizeTimeZone("Europe/Paris"), "Europe/Paris");
  assert.equal(normalizeTimeZone("Mars/Olympus"), null);
  assert.equal(currencyForRegion("DE"), "EUR");
  assert.equal(currencyForRegion("JP"), "JPY");
  // Bulgaria joined the euro on 1 January 2026; Zimbabwe has used the ZiG (ZWG) since 2024.
  assert.equal(currencyForRegion("BG"), "EUR");
  assert.equal(currencyForRegion("ZW"), "ZWG");
  assert.equal(profileFromDevice({ locale: "bg-BG", timeZone: "Europe/Sofia" }).currency, "EUR");
  assert.equal(profileFromDevice({ locale: "en-US", timeZone: "Europe/Sofia" }).currency, "EUR");
  assert.equal(regionOfTimeZone("America/Chicago"), "US");
  // A browser saying en-US in Kuala Lumpur pays in ringgit and writes dates day first: the zone's region wins.
  assert.deepEqual(profileFromDevice({ locale: "en-US", timeZone: "Asia/Kuala_Lumpur" }), { locale: "en-MY", timeZone: "Asia/Kuala_Lumpur", currency: "MYR" });
  assert.deepEqual(profileFromDevice({ locale: "fr-CA", timeZone: "UTC" }), { locale: "fr-CA", timeZone: "UTC", currency: "CAD" });
  assert.deepEqual(profileFromDevice({ locale: "garbage!", timeZone: 7 }), {});
  assert.deepEqual(localeHeaders({ locale: "en-GB", timeZone: "Europe/London" }), { "x-locale": "en-GB", "x-time-zone": "Europe/London" });
});

test("the locale takes its time zone's region, so an en-US browser elsewhere never flips numeric dates", () => {
  assert.equal(localeInZone("en-US", "Asia/Kuala_Lumpur"), "en-MY");
  assert.equal(localeInZone("en", "Asia/Singapore"), "en-SG");
  assert.equal(localeInZone("zh-Hant-TW", "Asia/Hong_Kong"), "zh-Hant-HK", "the script is kept");
  assert.equal(localeInZone("en-US", "America/Chicago"), "en-US", "already the zone's region");
  assert.equal(localeInZone("en-US", "UTC"), "en-US", "a zone with no region leaves it");
  assert.equal(localeInZone("en-GB", null), "en-GB");
  assert.equal(monthFirst("en-US"), true);
  assert.equal(monthFirst("ja-JP"), true);
  assert.equal(monthFirst("en-MY"), false);
  assert.equal(monthFirst("en-GB"), false);
  assert.equal(monthFirst(undefined), false);
});

test("money fields and the EXTRACT prompt read in the tenant's currency and time zone", () => {
  const usd = describeFields(TILL.fields, { currency: "GBP", locale: "en-GB" });
  assert.match(usd, /price \(currency\): Price\. Currency GBP \(British pounds\)/);
  // A field's own currency wins.
  assert.match(describeFields(BILLING.fields, { currency: "EUR" }), /Currency USD/);
  assert.match(describeFields(TILL.fields), /Currency MYR/, "MYR when nothing is known");
  assert.equal(fieldOptionsSummary({ type: "currency", options: {} }, "JPY"), "JPY");
  const prompt = extractSystemPrompt("2026-10-06T07:00:00-05:00", { timeZone: "America/Chicago", currency: "USD", currencyName: "US dollars", monthFirst: true });
  assert.match(prompt, /America\/Chicago/);
  assert.match(prompt, /month first: 3\/4 is the 4th of March/);
  assert.match(extractSystemPrompt("2026-10-06T07:00:00+01:00", { timeZone: "Europe/London", currency: "GBP", currencyName: "British pounds", monthFirst: false }), /day first: 3\/4 is the 3rd of April/);
  assert.match(prompt, /YYYY-MM-DDTHH:mm:ss-05:00/);
  assert.match(prompt, /US dollars \(USD\)/);
  assert.doesNotMatch(prompt, /Kuala_Lumpur|\+08:00|ringgit|nasi|coffee|invoice|gym/i, "no hard-coded locale or domain examples");
});

test("cleanTextSpan keeps working on the old shapes", () => {
  const t = "uh I spent 12 ringgit on a desk lamp yesterday lah";
  assert.equal(cleanTextSpan(t, parseValues(t, ctx)), "desk lamp");
});

// ---------- database ----------

describe("tenant locale profile and near-duplicate captures (database)", { skip }, () => {
  type Lib = { db: typeof import("@/lib/db/client").db; withTenant: typeof import("@/lib/db/client").withTenant; t: typeof import("@/lib/db/schema"); eq: typeof import("drizzle-orm").eq; locale: typeof import("@/lib/ingest/locale"); pipeline: typeof import("@/lib/ai/pipeline") };
  let lib: Lib;
  let tenantId: string;
  let collectionId: string;

  before(async () => {
    const [client, t, drizzle, locale, pipeline] = await Promise.all([import("@/lib/db/client"), import("@/lib/db/schema"), import("drizzle-orm"), import("@/lib/ingest/locale"), import("@/lib/ai/pipeline")]);
    lib = { db: client.db, withTenant: client.withTenant, t, eq: drizzle.eq, locale, pipeline };
    const [tenant] = await lib.db.insert(t.tenants).values({ name: "values test" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
    collectionId = await lib.withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(t.apps).values({ tenantId, slug: `till-${randomUUID().slice(0, 8)}`, name: "Till", prompt: "a till" }).returning({ id: t.apps.id });
      const [col] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "sales", label: "Sales" }).returning({ id: t.collections.id });
      return col.id;
    });
  });

  after(async () => {
    if (!lib) return;
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  test("a new tenant reads the defaults, adopts the first device's profile once, then keeps it", async () => {
    const { locale } = lib;
    locale.invalidateTenantLocale(tenantId);
    const before = await locale.tenantLocale(tenantId);
    assert.equal(before.seen, false);
    assert.equal(before.currency, "MYR");
    assert.equal(before.locale, "en-MY");
    // A device that reports only one of the two locks nothing: the next one that reports both still sets the profile.
    await locale.adoptDeviceLocale(tenantId, { locale: "ja-JP" });
    await locale.adoptDeviceLocale(tenantId, { timeZone: "Asia/Tokyo" });
    locale.invalidateTenantLocale(tenantId);
    assert.equal((await locale.tenantLocale(tenantId)).seen, false);
    await locale.adoptDeviceLocale(tenantId, { locale: "en-GB", timeZone: "Europe/London" });
    locale.invalidateTenantLocale(tenantId);
    const set = await locale.tenantLocale(tenantId);
    assert.deepEqual({ ...set }, { currency: "GBP", timeZone: "Europe/London", locale: "en-GB", seen: true });
    // A second device does not change it.
    locale.invalidateTenantLocale(tenantId);
    await locale.adoptDeviceLocale(tenantId, { locale: "ja-JP", timeZone: "Asia/Tokyo" });
    locale.invalidateTenantLocale(tenantId);
    assert.equal((await locale.tenantLocale(tenantId)).currency, "GBP");
  });

  test("a profile stored verbatim (en-US adopted in Kuala Lumpur) reads in the zone's region, so numeric dates stay day first", () => {
    const { profileOf } = lib.locale;
    const stored = profileOf({ currency: "MYR", timeZone: "Asia/Kuala_Lumpur", locale: "en-US", localeSetAt: new Date() });
    assert.equal(stored.locale, "en-MY");
    assert.deepEqual(vals("dentist 3/4", { ...ctx, locale: stored.locale }).map((x) => x.value), ["2026-04-03"]);
    assert.equal(profileOf({ currency: "USD", timeZone: "America/New_York", locale: "en-US", localeSetAt: new Date() }).locale, "en-US", "a US tenant still reads month first");
  });

  test("the same entry accepted seconds apart is found; one a minute apart, similar, of another kind or table is not", async () => {
    const { withTenant, t, pipeline } = lib;
    const ago = (ms: number) => new Date(Date.now() - ms);
    const { recordId, later } = await withTenant(tenantId, async (tx) => {
      const [rec] = await tx.insert(t.records).values({ tenantId, collectionId, data: { product: "rent" } }).returning({ id: t.records.id });
      await tx.insert(t.captures).values({ tenantId, kind: "text", status: "saved", transcript: "Paid 300 today.", collectionId, recordIds: [rec.id], entries: [{ product: "rent" }], createdAt: ago(3_000) });
      // The same set of an exercise, a minute earlier: a second entry the person meant.
      await tx.insert(t.captures).values({ tenantId, kind: "text", status: "saved", transcript: "Bench press 60 kg, 10 reps", collectionId, recordIds: [rec.id], entries: [], createdAt: ago(60_000) });
      // Accepted now (still processing) with the bench press entry: the window is measured from its acceptance.
      const [cap] = await tx.insert(t.captures).values({ tenantId, kind: "text", status: "processing", transcript: "", collectionId }).returning({ id: t.captures.id });
      return { recordId: rec.id, later: cap.id };
    });
    const twin = await withTenant(tenantId, (tx) => pipeline.recentResend(tx, tenantId, collectionId, "text", "paid 300 today", undefined));
    assert.ok(twin);
    assert.deepEqual(twin.recordIds, [recordId]);
    const find = (kind: "voice" | "text", transcript: string, table = collectionId, captureId?: string) => withTenant(tenantId, (tx) => pipeline.recentResend(tx, tenantId, table, kind, transcript, captureId));
    assert.equal(await find("text", "paid 300 today", collectionId, later).then((r) => r?.id), twin.id, "accepted seconds after it");
    assert.equal(await find("text", "paid 301 today"), null);
    assert.equal(await find("text", "paid 300 today for the flat"), null, "similar, not the same");
    assert.equal(await find("text", "bench press 60 kg 10 reps", collectionId, later), null, "a minute apart");
    assert.equal(await find("voice", "paid 300 today"), null, "another kind");
    assert.equal(await find("text", "paid 300 today", randomUUID()), null, "another table");
  });
});
