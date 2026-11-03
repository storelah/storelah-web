/**
 * Routing and the save/hold gate, model-free, on generic and varied apps (a pottery studio's sales and supplies, a
 * travel fund in GBP, a tutoring ledger, a stamp collection, a sleep log, a dog-walking log): a "one" that stands in for
 * a thing, the subject gate (no auto-save for an entry that names nothing), an unfamiliar word with a bare number held,
 * a named currency read next to its amount, which way a money table's money goes, fill-ability for unit fields, the
 * person's habits and their records' words as routing evidence, and the extraction context that no longer shows
 * numbers a past entry did not say. No network, no database.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { listCollections } from "@/lib/apps";
import type { App, Field, FieldOptions, FieldType } from "@/lib/db/schema";
import {
  affinityShares,
  entryShape,
  extractContext,
  habitExamples,
  habitShares,
  saidNumbers,
  subjectWeighted,
  wordOverlap,
  type PastEntry,
} from "@/lib/ingest/memory";
import { againstDirection, entryDirection, tableDirection } from "@/lib/ingest/direction";
import { canonicalUnit, parseValues } from "@/lib/ingest/parse";
import { fillability, fuseRoute, habitDisagrees, asksWithoutValue, namesSubject, NONE_KEY, nothingToRecord, onlyNamesPlace, routeOutcome, subjectGate, subjectWords, thinEntry, withoutProformOnes } from "@/lib/ingest/plan";
import { cleanTextSpan } from "@/lib/ingest/record";
import { attachCurrency, currencyFit, currencyField, saidCurrency, withCurrency } from "@/lib/ingest/said-currency";
import { tableCard } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/cards";
import { pastEntriesBlock, type AppCtx } from "@/prompts/PROMPTS-INGEST-DATA/DECIDE/questions";

type Col = Awaited<ReturnType<typeof listCollections>>[number];

const ctx = { today: "2026-10-06", now: "2026-10-06T12:00:00+01:00", timeZone: "Europe/London", currency: "GBP", locale: "en-GB" };
const fuseCfg = { fillWeight: 1, memoryWeight: 1.5, noneDiscount: 0.35, habitWeight: 1, affinityWeight: 1.5 };

let n = 0;
const id = () => `00000000-0000-4000-9100-${String(++n).padStart(12, "0")}`;
function app(name: string, description = ""): App {
  return { id: id(), tenantId: "t", slug: name.toLowerCase(), name, description, prompt: description, color: null, themed: true, icon: null, iconColor: null, config: null, engineState: null, templateSlug: null, templateRevision: null, clientKey: null, createdAt: new Date(0) };
}
type Spec = [key: string, label: string, type: FieldType, options?: FieldOptions];
function col(a: App, label: string, description: string, specs: Spec[]): Col {
  const cid = id();
  const fields: Field[] = specs.map(([key, flabel, type, options = {}], i) => ({ id: id(), tenantId: "t", collectionId: cid, key, label: flabel, type, required: false, options, description: "", position: i }));
  return { id: cid, tenantId: "t", appId: a.id, key: label.toLowerCase().replace(/\W+/g, "_"), label, description, dateFieldKey: null, position: 0, recordCount: 0, writePolicy: "open", schemaLocked: false, signedFieldKey: null, createdAt: new Date(0), app: a, fields };
}
const choices = (...xs: string[]) => ({ choices: xs.map((v) => ({ value: v, label: v })) });

const studio = app("Studio", "My pottery business.");
const fund = app("Travel fund");
const tutoring = app("Tutoring");
const stamps = app("Stamps");
const sleep = app("Sleep");
const dogs = app("Dog walks");
const SALES = col(studio, "Sales", "", [["piece", "Piece", "text"], ["price", "Price", "currency"], ["when", "When", "date", { defaultNow: true }]]);
const SUPPLIES = col(studio, "Supplies", "", [["supplier", "Supplier", "text"], ["cost", "Cost", "currency"], ["notes", "Notes", "text"]]);
const TRIPS = col(fund, "Trip costs", "", [["what", "What", "text"], ["amount", "Amount", "currency"], ["currency", "Currency", "select", choices("GBP", "EUR", "JPY")]]);
const LESSONS = col(tutoring, "Lessons", "", [["student", "Student", "text"], ["fee", "Fee", "currency"], ["paid", "Paid", "boolean"]]);
const STAMPS = col(stamps, "Collection", "", [["stamp", "Stamp", "text"], ["year", "Year", "number"], ["condition", "Condition", "select", choices("Mint", "Used")]]);
const NIGHTS = col(sleep, "Nights", "", [["hours", "Hours", "number", { unit: "hours" }], ["quality", "Quality", "select", choices("Good", "Poor")]]);
const WALKS = col(dogs, "Walks", "", [["dog", "Dog", "text"], ["distance", "Distance", "number", { unit: "km" }], ["notes", "Notes", "text"]]);

const parse = (s: string, c: Partial<typeof ctx> = {}) => withoutProformOnes(s, parseValues(s, { ...ctx, ...c }));
const spanOf = (s: string) => cleanTextSpan(s, parse(s));

// ---------- A "one" that stands for a thing ----------

test("a 'one' after a determiner names a thing, it does not count one", () => {
  for (const s of ["the striped one", "that one", "the other ones", "this big one"]) {
    assert.equal(parse(s).candidates.length, 0, s);
  }
  // Counting: no determiner in front, or a value of its own.
  assert.equal(parse("one glaze bucket 12 pounds").candidates.filter((c) => c.value === 1).length, 1);
  assert.equal(parse("add one more lap").candidates.length, 1);
});

// ---------- The subject gate ----------

test("namesSubject: words that name something, not pronouns, articles or a trailing stand-in", () => {
  for (const s of ["teapot", "blue teapot", "Priya", "penny black"]) assert.ok(namesSubject(s), s);
  for (const s of ["", "it", "this one", "striped one", "that thing", "the", "me", "-", "- ,"]) assert.ok(!namesSubject(s), s);
  assert.deepEqual(subjectWords("the blue teapot"), ["blue", "teapot"]);
  assert.deepEqual(subjectWords("-"), []);
});

test("subject gate: a bare number or a stand-in never saves into a table that names its entries", () => {
  assert.equal(subjectGate(SALES.fields, spanOf("seven"), parse("seven")), "no subject");
  assert.equal(subjectGate(SALES.fields, spanOf("the striped one"), parse("the striped one")), "no subject");
  assert.equal(subjectGate(SALES.fields, spanOf("teapot 45"), parse("teapot 45")), null);
  // The rows to be saved must not hold a stand-in either (an extraction that kept "striped one").
  assert.equal(subjectGate(SALES.fields, "teapot", parse("teapot 45"), [{ piece: "striped one", price: 45 }]), "no subject");
  assert.equal(subjectGate(SALES.fields, "teapot", parse("teapot 45"), [{ piece: "teapot", price: 45 }]), null);
});

test("subject gate: a quantity in the table's own unit names what was measured; a table of numbers needs more than a bare number", () => {
  assert.equal(subjectGate(WALKS.fields, spanOf("3 km"), parse("3 km")), null);
  assert.equal(subjectGate(WALKS.fields, spanOf("3"), parse("3")), "no subject");
  assert.equal(subjectGate(NIGHTS.fields, spanOf("7 hours"), parse("7 hours")), null);
  assert.equal(subjectGate(NIGHTS.fields, spanOf("seven"), parse("seven")), "no subject");
  assert.equal(subjectGate(NIGHTS.fields, spanOf("slept badly 5"), parse("slept badly 5")), null);
});

test("subject gate: the names of the place it goes are not what the entry is about", () => {
  const places = [studio.name, SALES.label];
  assert.equal(subjectGate(SALES.fields, spanOf("For studio, sales,"), parse("For studio, sales,"), [], places), "no subject");
  assert.equal(subjectGate(SALES.fields, spanOf("studio sale 60"), parse("studio sale 60"), [], places), "no subject");
  assert.equal(subjectGate(SALES.fields, spanOf("sold a teapot 60"), parse("sold a teapot 60"), [], places), null);
  assert.equal(subjectGate(SALES.fields, spanOf("studio teapot 60"), parse("studio teapot 60"), [], places), null);
  // A table that names nothing keeps its own rule (a lone app name there asks for the details as before).
  assert.equal(subjectGate(NIGHTS.fields, spanOf("sleep"), parse("sleep"), [], [sleep.name, NIGHTS.label]), null);
});

test("only the app's or table's name, in any spelling, with no value: the gate sees it, and it is nothing to record", () => {
  const todos = app("To-dos");
  const TASKS = col(todos, "Tasks", "", [["task", "Task", "text"], ["due", "Due", "date"], ["status", "Status", "select", choices("todo", "done")]]);
  const money = app("Money");
  const EXPENSES = col(money, "Expenses", "", [["item", "Item", "text"], ["amount", "Amount", "currency"]]);
  const tasks = [todos.name, TASKS.label];
  const spend = [money.name, EXPENSES.label];
  // A hyphenated word stays whole once the dangling "to" is cut ("To-dos" was "-dos", which no gate read as the name).
  assert.equal(spanOf("To-dos"), "To-dos");
  assert.equal(spanOf("check-in"), "check-in");
  for (const t of ["To-dos", "todos", "To do list", "TODOS!", "my to-do list", "To-do.", "Tasks", "To-dos tasks"]) {
    assert.equal(subjectGate(TASKS.fields, spanOf(t), parse(t), [], tasks), "no subject", t);
    assert.ok(onlyNamesPlace(TASKS.fields, spanOf(t), parse(t), tasks), t);
  }
  for (const t of ["Money", "money app", "Expenses", "money expenses"]) assert.ok(onlyNamesPlace(EXPENSES.fields, spanOf(t), parse(t), spend), t);
  // A value, a word that is not the place's name, or a word the person has saved as a task's name: not this rule.
  for (const t of ["Money 12 ringgit", "money for lunch", "to-dos tomorrow"]) assert.ok(!onlyNamesPlace(t.startsWith("to-dos") ? TASKS.fields : EXPENSES.fields, spanOf(t), parse(t), t.startsWith("to-dos") ? tasks : spend), t);
  assert.ok(!onlyNamesPlace(TASKS.fields, spanOf("call mum"), parse("call mum"), tasks));
  assert.ok(!onlyNamesPlace(TASKS.fields, spanOf("Tasks"), parse("Tasks"), tasks, [{ task: "tasks for the week" }]));
  // A container word alone is the place too, unless the person's own rows name an entry with it.
  for (const t of ["table", "page", "list"]) assert.ok(onlyNamesPlace(EXPENSES.fields, spanOf(t), parse(t), spend), t);
  for (const t of ["table", "Tables", "page"]) {
    const own = [{ item: t === "page" ? "Page boy fee" : "Dining table" }];
    assert.ok(!onlyNamesPlace(EXPENSES.fields, spanOf(t), parse(t), spend, own), t);
    assert.equal(subjectGate(EXPENSES.fields, spanOf(t), parse(t), [], spend, own), null, t);
  }
  // A table that names nothing keeps asking for the details of a lone app name (subjectGate's rule for it).
  assert.ok(!onlyNamesPlace(NIGHTS.fields, spanOf("sleep"), parse("sleep"), [sleep.name, NIGHTS.label]));
  // Edge hyphens name nothing: "To-" still is nothing to record.
  assert.deepEqual(subjectWords("To- -dos"), ["dos"]);
});

test("a trailing \"each of them\" points back at the things named: no stand-in, the gate lets it through (benchmark 1191c074)", () => {
  const money = app("Money");
  const EXPENSES = col(money, "Expenses", "", [["item", "Item", "text"], ["amount", "Amount", "currency"]]);
  const places = [money.name, EXPENSES.label];
  const t = "Dak Silama, fried rice, and chicken curry mee, each of them is ten ringgit.";
  assert.equal(spanOf(t), "Dak Silama fried rice and chicken curry mee");
  assert.equal(subjectGate(EXPENSES.fields, spanOf(t), parse(t), [], places), null);
  for (const s of ["nasi lemak and teh tarik, both of them five pounds", "three kopi, each one is two pounds", "milo and roti canai, all of them 5 pounds"]) {
    assert.ok(namesSubject(spanOf(s)), s);
    assert.equal(subjectGate(EXPENSES.fields, spanOf(s), parse(s), [], places), null, s);
  }
  // With nothing named before it, it still names nothing.
  for (const s of ["each of them 10 pounds", "the blue one 45"]) assert.equal(subjectGate(EXPENSES.fields, spanOf(s), parse(s), [], places), "no subject", s);
});

test("subject gate: a place name the person has saved as an entry's name in that table names what it is", () => {
  const stampApp = app("Stamps");
  const SEALS = col(stampApp, "Stamps", "", [["stamp", "Stamp", "text"], ["cost", "Cost", "currency"]]);
  const places = [stampApp.name, SEALS.label];
  const t = "stamp 3 pounds";
  // Nothing of theirs says so yet: held, as for any entry that only names the place.
  assert.equal(subjectGate(SEALS.fields, spanOf(t), parse(t), [], places), "no subject");
  // Their own rows there hold it as a name (the newest rows, or a similar entry saved there): it names the entry.
  assert.equal(subjectGate(SEALS.fields, spanOf(t), parse(t), [], places, [{ stamp: "first class stamps", cost: 4 }]), null);
  // A word only in a field that does not name the entry (a number, a note) does not count.
  assert.equal(subjectGate(SEALS.fields, spanOf(t), parse(t), [], places, [{ stamp: "airmail", cost: 4, notes: "stamp" }]), "no subject");
  // The studio's sales still hold "studio sale 60" when no sale was ever named that.
  const sales = [studio.name, SALES.label];
  assert.equal(subjectGate(SALES.fields, spanOf("studio sale 60"), parse("studio sale 60"), [], sales, [{ piece: "teapot", price: 45 }]), "no subject");
});

test("thin entry: one unfamiliar word and a bare number is held; two words, a familiar word or a currency is not", () => {
  const seen = { affinity: {}, similar: [] as { transcript: string }[] };
  assert.ok(thinEntry(parse("Priya 60"), spanOf("Priya 60"), seen));
  assert.ok(!thinEntry(parse("blue teapot 60"), spanOf("blue teapot 60"), seen));
  assert.ok(!thinEntry(parse("Priya 60 pounds"), spanOf("Priya 60 pounds"), seen));
  assert.ok(!thinEntry(parse("Priya 60"), spanOf("Priya 60"), { affinity: { c3: 0.4 }, similar: [] }));
  assert.ok(!thinEntry(parse("Priya 60"), spanOf("Priya 60"), { affinity: {}, similar: [{ transcript: "priya 55 maths" }] }));
});

test("habits disagree when most entries said this way went to another table and the winner got little of them", () => {
  assert.equal(habitDisagrees({ c0: 0.6, c3: 0.1 }, "c3"), true);
  assert.equal(habitDisagrees({ c0: 0.6, c3: 0.1 }, "c0"), false);
  // No habit, a weak one, or a winner with a fair share of it: the decision stands.
  assert.equal(habitDisagrees({}, "c3"), false);
  assert.equal(habitDisagrees(undefined, "c3"), false);
  assert.equal(habitDisagrees({ c0: 0.4, c3: 0.1 }, "c3"), false);
  assert.equal(habitDisagrees({ c0: 0.6, c3: 0.35 }, "c3"), false);
});

test("nothing to record: no value and no word that names anything", () => {
  for (const t of ["To-", "uh, it", "yes", "-"]) assert.ok(nothingToRecord(t, parse(t)), t);
  for (const t of ["the blue one", "three", "teapot", "yesterday", "how much did I spend on stamps this week", "who is picking up the kids on friday"]) {
    assert.ok(!nothingToRecord(t, parse(t)), t);
  }
  // However sure a table looks, such an utterance is not saved or held.
  const cfg = { autosave: 0.6, rescueTable: 0.2, rescueFloor: 0.05 };
  assert.equal(routeOutcome({ target: true, targetConfidence: 0.9, best: 0.9 }, parse("To-"), cfg, "To-"), "none");
  assert.equal(routeOutcome({ target: true, targetConfidence: 0.9, best: 0.9 }, parse("teapot 60"), cfg, "teapot 60"), "routed");
});

test("a question with no value in it: held in the table that won, failed when none of these won", () => {
  const asks = ["how much did I spend on stamps this week", "what did I sell yesterday", "which dog did I walk today", "berapa banyak saya belanja", "What should I get Mum for her birthday", "who is picking up the kids on friday", "How often should I water the fern"];
  for (const t of asks) assert.ok(asksWithoutValue(t, parse(t)), t);
  for (const t of ["when I have time, glaze the vase", "can you add the vase tomorrow", "how much is 60 for the vase", "teapot 60"]) assert.ok(!asksWithoutValue(t, parse(t)), t);
  const cfg = { autosave: 0.6, rescueTable: 0.2, rescueFloor: 0.05 };
  for (const t of asks) {
    // A table of free text the decision chose with confidence keeps it, for the person to confirm; never auto-saved.
    assert.equal(routeOutcome({ target: true, targetConfidence: 0.95, best: 0.95 }, parse(t), cfg, t), "held", t);
    assert.equal(routeOutcome({ target: true, targetConfidence: 0.4, best: 0.4 }, parse(t), cfg, t), "held", t);
    // "None of these" won: not rescued as an entry.
    assert.equal(routeOutcome({ target: false, targetConfidence: 0, best: 0.45 }, parse(t), cfg, t), "none", t);
  }
});

// ---------- A currency named next to its amount ----------

test("a currency named by locale data is read next to its amount, in any tenant currency", () => {
  const myr = { currency: "MYR", locale: "en-MY" };
  const cases: [string, string | null, string][] = [
    ["30 euros for the kiln repair", "EUR", "kiln repair"],
    ["JPY 4000 train pass", "JPY", "train pass"],
    ["museum ticket 12 Singapore dollars", "SGD", "museum ticket"],
    ["Priya 300", null, "Priya"],
    ["5 pounds of clay", null, "pounds of clay"],
  ];
  for (const [s, code, span] of cases) {
    const v = parse(s, myr);
    const said = saidCurrency(s, v, "en-MY", "MYR");
    assert.equal(said?.code ?? null, code, s);
    const parsed = attachCurrency(v, said);
    assert.equal(cleanTextSpan(s, parsed), span, s);
    if (code) assert.deepEqual(parsed.candidates.filter((c) => c.role === "amount").map((c) => c.unit), [code], s);
  }
});

test("a currency noun shared by several countries is the tenant's own money, never one country's unless qualified", () => {
  const cases: [string, string, string, string | null][] = [
    ["tacos 50 pesos", "es-MX", "MXN", null],
    ["lunch 500 pesos", "es-CO", "COP", null],
    ["paid 500 francs", "fr-SN", "XOF", null],
    ["dinner 40 riyals", "en-QA", "QAR", null],
    ["coffee 20 dirhams", "fr-MA", "MAD", null],
    ["15 euros for paint", "de-DE", "EUR", null],
    // A bare shared noun names no one currency in another tenant either.
    ["tacos 50 pesos", "en-MY", "MYR", null],
    ["fondue 30 francs", "en-MY", "MYR", null],
    // Qualified, or a code: the foreign currency is still read.
    ["tacos 50 Mexican pesos", "en-MY", "MYR", "MXN"],
    ["souvenir 200 Philippine pesos", "es-MX", "MXN", "PHP"],
    ["fondue 30 Swiss francs", "en-MY", "MYR", "CHF"],
    ["hotel SGD 300", "en-MY", "MYR", "SGD"],
    ["app 20 US dollars", "en-MY", "MYR", "USD"],
    ["water 5 Saudi riyals", "en-QA", "QAR", "SAR"],
  ];
  for (const [s, locale, currency, code] of cases) {
    const v = parse(s, { locale, currency });
    assert.equal(saidCurrency(s, v, locale, currency)?.code ?? null, code, `${s} (${locale} ${currency})`);
  }
});

test("a currency's minor-unit word said after a number is that many hundredths of it, in the tenant's money or another", () => {
  const cases: [string, string, string, string, number][] = [
    ["gum 50 pence", "en-MY", "MYR", "GBP", 0.5],
    ["tip 20 satang", "en-MY", "MYR", "THB", 0.2],
    ["sweets 30 pennies", "en-MY", "MYR", "GBP", 0.3],
  ];
  for (const [s, locale, currency, code, value] of cases) {
    const v = parse(s, { locale, currency });
    const parsed = attachCurrency(v, saidCurrency(s, v, locale, currency));
    assert.deepEqual(parsed.candidates.filter((c) => c.role === "amount").map((c) => [c.unit, c.value]), [[code, value]], s);
  }
  // The tenant's own minor unit is its own money: no foreign currency is named, the parser already divided it.
  for (const [s, locale, currency, value] of [["coffee 80 pence", "en-GB", "GBP", 0.8], ["tip 50 satang", "th-TH", "THB", 0.5], ["gum 50 sen", "en-MY", "MYR", 0.5]] as const) {
    const v = parse(s, { locale, currency });
    assert.equal(saidCurrency(s, v, locale, currency), null, s);
    assert.deepEqual(v.candidates.filter((c) => c.role === "amount").map((c) => c.value), [value], s);
  }
});

test("currency fit: a table that would store the amount as the wrong money is discounted; a currency field takes it", () => {
  assert.equal(currencyFit(TRIPS.fields, "EUR", "GBP", 0.25), 1);
  assert.equal(currencyFit(SALES.fields, "EUR", "GBP", 0.25), 0.25);
  assert.equal(currencyFit(SALES.fields, "GBP", "GBP", 0.25), 1);
  assert.equal(currencyFit(STAMPS.fields, "EUR", "GBP", 0.25), 1);
  assert.equal(currencyField(TRIPS.fields)?.key, "currency");
  assert.deepEqual(withCurrency(TRIPS.fields, { what: "ferry", amount: 30 }, "EUR"), { what: "ferry", amount: 30, currency: "EUR" });
  assert.deepEqual(withCurrency(TRIPS.fields, { what: "ferry", currency: "JPY" }, "EUR"), { what: "ferry", currency: "JPY" });
  assert.deepEqual(withCurrency(TRIPS.fields, { what: "ferry" }, "USD"), { what: "ferry" });
  assert.deepEqual(withCurrency(SALES.fields, { piece: "mug" }, "EUR"), { piece: "mug" });
});

test("fused route: the fit factor moves an amount in another currency to the table that can record it", () => {
  const jev = { c0: 0.6, c1: 0.38, [NONE_KEY]: 0.02 };
  const fill = { c0: 1, c1: 1 };
  const plain = fuseRoute({ jev, fill, memory: {}, entryLike: true }, fuseCfg);
  assert.equal(Object.keys(plain.probabilities)[0], "c0");
  const fitted = fuseRoute({ jev, fill, memory: {}, fit: { c0: 0.25, c1: 1 }, entryLike: true }, fuseCfg);
  assert.equal(Object.keys(fitted.probabilities)[0], "c1");
});

// ---------- Which way a money table's money goes ----------

test("money direction from the schema's own role and table words, said on the card; roles that depend on who keeps the table say nothing", () => {
  assert.equal(tableDirection(SUPPLIES), "out");
  assert.equal(tableDirection(SALES), "in");
  // A Student (tutoring income, or a parent's tuition costs), a trip fund, a table with no money: no direction.
  for (const t of [LESSONS, TRIPS, STAMPS, WALKS]) assert.equal(tableDirection(t), null, t.label);
  const shop = app("Workshop");
  const owed = col(shop, "Receivables", "", [["customer", "Customer", "text"], ["due", "Due", "currency"]]);
  const vendors = col(shop, "Orders", "", [["vendor", "Vendor", "text"], ["total", "Total", "currency"]]);
  const pelanggan = col(shop, "Hutang pelanggan", "", [["pelanggan", "Pelanggan", "text"], ["jumlah", "Jumlah", "currency"]]);
  const both = col(shop, "Ledger", "", [["client", "Client", "text"], ["supplier", "Supplier", "text"], ["sum", "Sum", "currency"]]);
  const tuition = col(shop, "Tuition", "", [["student", "Student", "text"], ["fee", "Fee", "currency"]]);
  assert.equal(tableDirection(owed), "in");
  assert.equal(tableDirection(vendors), "out");
  assert.equal(tableDirection(pelanggan), "in");
  assert.equal(tableDirection(both), null);
  assert.equal(tableDirection(tuition), null);
  assert.match(tableCard(SALES), /money owed or paid TO the person/);
  assert.match(tableCard(SUPPLIES), /money the person pays out/);
  for (const t of [LESSONS, TRIPS, STAMPS, tuition]) assert.doesNotMatch(tableCard(t), /owed|pays out|paid TO/, t.label);
});

test("money direction from the entry's grammar: who owes or pays whom, not a phrase list", () => {
  const into = ["Priya owes me 60", "owes me ten pounds", "Marcus still owes us 1200 for the deck", "Tan hutang saya RM40", "Siti berhutang dengan kami 300", "lent Oskar 25 euros", "he will pay me back 80 on Friday"];
  for (const t of into) assert.equal(entryDirection(t), "in", t);
  const out = ["I owe Priya 60", "we still owe the builder 900", "saya hutang Ali 15", "Mum lent me 200", "I borrowed 30 from Dev"];
  for (const t of out) assert.equal(entryDirection(t), "out", t);
  // A plain transfer, the person's own spending, "my debt" said in Malay, or both ways at once: no direction.
  const neither = ["the cashier gave me 2 dollars change", "the gallery paid me 300", "paid 60 for clay", "lunch 12", "hutang saya 50", "remind Priya about the invoice", "Jo owes me 20 and I owe Jo 5"];
  for (const t of neither) assert.equal(entryDirection(t), null, t);
  // Malay: the word before "hutang saya" is the debtor only when it names someone; a payment verb makes it the speaker
  // paying their own debt.
  for (const t of ["bayar hutang saya 50 ringgit", "dah bayar hutang aku RM50", "lunas hutang saya kat bank 200", "settle hutang saya dengan Ali 100", "ansuran hutang saya 300", "Bayar hutang saya 50", "paid my debt to Jo 20"]) assert.equal(entryDirection(t), "out", t);
  for (const t of ["Ali hutang saya 50", "semalam Ali hutang saya 50", "dia hutang saya 20", "kawan hutang dengan saya 20"]) assert.equal(entryDirection(t), "in", t);
  // "<kin> saya hutang saya": the pronoun after the person word is a possessive ("my friend owes me"), never "I owe".
  for (const t of ["Kawan saya hutang saya 100", "Adik aku hutang aku 50", "Bos saya hutang saya gaji 2000", "kawan saya hutang dengan saya 30"]) assert.equal(entryDirection(t), "in", t);
  for (const t of ["Saya hutang adik saya 50", "semalam saya hutang kawan 20"]) assert.equal(entryDirection(t), "out", t);
  // A capital that only starts the sentence, on a word that heads the speaker's own debt, is not a person.
  for (const t of ["Jumlah hutang saya 500", "Total hutang saya RM500", "Kereta hutang saya 300"]) assert.equal(entryDirection(t), null, t);
  // An acronym in capitals names an institution, not a person owing the speaker.
  for (const t of ["PTPTN hutang saya 300", "semalam MARA hutang saya 200"]) assert.equal(entryDirection(t), null, t);
  assert.ok(againstDirection("in", "out"));
  assert.ok(!againstDirection("in", null) && !againstDirection(null, "out") && !againstDirection("out", "out"));
  // The fit factor moves "<someone> owes me" from a table that pays out to the one that takes money in.
  const jev = { s: 0.6, l: 0.3, [NONE_KEY]: 0.1 };
  const fused = fuseRoute({ jev, fill: { s: 1, l: 1 }, memory: {}, fit: { s: 0.35, l: 1 }, entryLike: true }, fuseCfg);
  assert.ok(fused.probabilities.l > fused.probabilities.s);
});

// ---------- Fill-ability ----------

test("fill-ability: a bare number fits a unit field only partly (the record builder never puts it there)", () => {
  const p = parse("Ruby 4");
  assert.equal(fillability(WALKS.fields, p, "Ruby"), 0.75);
  assert.equal(fillability(SALES.fields, p, "Ruby"), 1);
  assert.equal(fillability(STAMPS.fields, p, "Ruby"), 1);
  assert.equal(fillability(WALKS.fields, parse("Ruby 4 km"), "Ruby"), 1);
});

// ---------- The person's habits and their records' words ----------

const keyOf = (cid: string) => ({ [SALES.id]: "c0", [SUPPLIES.id]: "c1", [STAMPS.id]: "c2" })[cid];
const shapeOf = (s: string) => {
  const p = parse(s);
  const span = cleanTextSpan(s, p);
  return entryShape(p.candidates, namesSubject(span), canonicalUnit);
};

test("habits: entries said in the same shape point where the person filed such entries", () => {
  assert.deepEqual(shapeOf("teapot 45"), { exact: "number|words", coarse: "number|words" });
  assert.deepEqual(shapeOf("teapot 45 pounds"), { exact: "amount|words", coarse: "number|words" });
  assert.deepEqual(shapeOf("45"), { exact: "number", coarse: "number" });
  const past = [
    { transcript: "vase 80", collectionId: SALES.id, strong: false, shape: shapeOf("vase 80") },
    { transcript: "bowl set 120", collectionId: SALES.id, strong: false, shape: shapeOf("bowl set 120") },
    { transcript: "mug 18 pounds", collectionId: SALES.id, strong: true, shape: shapeOf("mug 18 pounds") },
    { transcript: "glaze from Potclays 40", collectionId: SUPPLIES.id, strong: false, shape: shapeOf("glaze from Potclays 40") },
    { transcript: "penny red 1864", collectionId: STAMPS.id, strong: false, shape: shapeOf("penny red 1864") },
    { transcript: "kiln wash 2 kg", collectionId: SUPPLIES.id, strong: false, shape: shapeOf("kiln wash 2 kg") },
  ];
  const shares = habitShares(shapeOf("jug 35"), past, keyOf);
  assert.ok(shares.c0 > shares.c1 && shares.c1 === shares.c2, JSON.stringify(shares));
  assert.ok(shares.c0 < 1);
  assert.deepEqual(habitShares(shapeOf("hello there"), past, keyOf), {});
  const ex = habitExamples(shapeOf("jug 35"), past);
  assert.equal(ex[0].collectionId, SALES.id);
  assert.equal(ex[0].count, 3);
  assert.deepEqual(ex[0].examples, ["vase 80", "bowl set 120"]);
});

test("affinity: tables whose records hold this entry's words, by overlap, with the matching values", () => {
  assert.equal(wordOverlap(["blue", "teapot"], "green teapot"), 0.5);
  assert.equal(wordOverlap(["teapot"], "Teapots"), wordOverlap(["teapots"], "teapot"));
  assert.ok(wordOverlap(["teapot"], "teapots") > 0.5);
  assert.equal(wordOverlap(["teapot"], "kiln shelf"), 0);
  const texts = new Map([
    [SALES.id, ["green teapot", "teapot small", "mug"]],
    [SUPPLIES.id, ["Potclays", "glaze"]],
    [STAMPS.id, ["penny black"]],
  ]);
  const { shares, related } = affinityShares(subjectWords("blue teapot"), texts, keyOf);
  assert.ok(shares.c0 > 0 && !shares.c1 && !shares.c2, JSON.stringify(shares));
  assert.deepEqual(related, [{ collectionId: SALES.id, values: ["green teapot", "teapot small"] }]);
  assert.deepEqual(affinityShares([], texts, keyOf), { shares: {}, related: [] });
});

test("fused route: habits and affinity move a close call to the person's usual table; weights at 0 leave it", () => {
  const jev = { c0: 0.35, c1: 0.45, [NONE_KEY]: 0.2 };
  const ev = { jev, fill: { c0: 1, c1: 1 }, memory: {}, habit: { c0: 0.6 }, affinity: { c0: 0.5 }, entryLike: true };
  assert.equal(Object.keys(fuseRoute(ev, fuseCfg).probabilities)[0], "c0");
  assert.equal(Object.keys(fuseRoute(ev, { ...fuseCfg, habitWeight: 0, affinityWeight: 0 }).probabilities)[0], "c1");
  // A matching record of theirs also says this is an entry: "none of these" is discounted as for memory.
  const none = fuseRoute({ jev: { c0: 0.3, [NONE_KEY]: 0.7 }, fill: { c0: null }, memory: {}, affinity: { c0: 0.6 }, entryLike: false }, fuseCfg);
  assert.equal(Object.keys(none.probabilities)[0], "c0");
});

test("memory: a similar past entry that shares none of the subject's words weighs a quarter", () => {
  const similar: PastEntry[] = [
    { transcript: "vase eighty pounds", collectionId: SALES.id, values: [], strong: false, similarity: 0.4 },
    { transcript: "Priya owes forty pounds", collectionId: LESSONS.id, values: [], strong: false, similarity: 0.4 },
  ];
  const w = subjectWeighted(similar, subjectWords("Priya owes me"));
  assert.deepEqual(
    w.map((e) => e.similarity),
    [0.1, 0.4],
  );
  assert.deepEqual(subjectWeighted(similar, []), similar);
});

test("extract context: no number a past entry did not say, and no numbers from the newest rows", () => {
  const jar = col(fund, "Jars", "", [["jar", "Jar", "text"], ["saved", "Saved", "currency"], ["target", "Target", "currency"]]);
  const similar: PastEntry[] = [{ transcript: "put forty into the Lisbon jar", collectionId: jar.id, values: [{ jar: "Lisbon", saved: 40, target: 900 }], strong: false, similarity: 0.6 }];
  const text = extractContext(jar, similar, new Map([[jar.id, [{ jar: "Kyoto", saved: 120, target: 2500 }]]]));
  assert.ok(text);
  assert.match(text, /said "put forty into the Lisbon jar" -> saved Jar "Lisbon", Saved 40/);
  assert.doesNotMatch(text, /900|2500|120/);
  assert.match(text, /recent row: Jar "Kyoto"/);
  assert.ok(saidNumbers("twelve fifty and 3").has(3));
});

test("decide state: related records and habits become context, only when there are any", () => {
  const apps: AppCtx[] = [{ key: "a0", app: studio, tables: [{ key: "c0", col: SALES }, { key: "c1", col: SUPPLIES }] }];
  const block = pastEntriesBlock(apps, [], [{ collectionId: SALES.id, values: ["green teapot"] }], [{ collectionId: SALES.id, count: 4, examples: ["vase 80"] }]);
  assert.ok(block);
  assert.match(block, /own records with the same words:\n- Sales \(Studio app\) has "green teapot"/);
  assert.match(block, /said the same way[\s\S]*went:\n- Sales \(Studio app\): 4 times, such as "vase 80"/);
  assert.equal(pastEntriesBlock(apps, [], [], []), null);
});
