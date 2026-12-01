// The app's currency (poc.html v88 round 64): one helper writes every amount, only its prefix changes, and the currency
// travels with each call into the formats, setup, the engine's words and Home's card.
import assert from "node:assert/strict";
import { test } from "node:test";

import { bindSummary, fillText, formatValue, plainText } from "../src/blocks/bind";
import { compactNumber as compactRaw, formatValue as formatFieldRaw, shortValue as shortRaw } from "../src/format";
import { noticeText } from "../src/logs/notification";
import { previewChange } from "../src/money/commands";
import { AMOUNT_PATTERN, CURRENCIES, CURRENCY_CODES, currencyLine, currencyOf, DEFAULT_CURRENCY, moneyText, senText } from "../src/money/currency";
import { lockedRowSheet, sourcesLine } from "../src/money/draft";
import { evaluateApp } from "../src/notify/evaluate";
import { lineRow, moneyItems } from "../src/notify/up-next";
import { today as todayValues } from "../src/money/values";
import { EXPENSES_CARD, EXPENSES_NOTIFY, EXPENSES_V2 } from "../src/templates/expenses";
import { aina } from "../src/templates/expenses-sample";
import { shownValue, tableModel } from "../src/templates/data-view";
import { checkAnswers, engineStart, inCurrency, setupText } from "../src/templates/setup";
import { AINA_ANSWERS } from "./expenses-v2";
import { ainaCommands } from "./money-fixtures";

const setup = EXPENSES_V2.setup!;

test("the board's six currencies, ringgit first and by default", () => {
  assert.deepEqual([...CURRENCY_CODES], ["MYR", "SGD", "USD", "IDR", "THB", "PHP"]);
  assert.equal(DEFAULT_CURRENCY, "MYR");
  assert.deepEqual(
    CURRENCIES.map((c) => [c.code, c.symbol, c.name, c.unit, c.prefix]),
    [
      ["MYR", "RM", "Malaysian ringgit", "ringgit", "RM "],
      ["SGD", "S$", "Singapore dollar", "Singapore dollars", "S$"],
      ["USD", "$", "US dollar", "US dollars", "$"],
      ["IDR", "Rp", "Indonesian rupiah", "rupiah", "Rp "],
      ["THB", "฿", "Thai baht", "baht", "฿"],
      ["PHP", "₱", "Philippine peso", "pesos", "₱"],
    ],
  );
  assert.equal(currencyLine("MYR"), "RM · Malaysian ringgit");
  assert.equal(currencyLine("SGD"), "S$ · Singapore dollar");
});

test("an unknown or missing code is ringgit", () => {
  for (const code of [undefined, null, "", "EUR", "myr", "RM"]) assert.equal(currencyOf(code).code, "MYR");
  assert.equal(moneyText(12, { currency: "EUR" }), "RM 12");
  assert.equal(moneyText(12), "RM 12");
});

test("each currency writes only its prefix: whole, cents and short", () => {
  const written = (style: "whole" | "cents" | "short", n: number) => CURRENCY_CODES.map((currency) => moneyText(n, { currency, style }));
  assert.deepEqual(written("whole", 12), ["RM 12", "S$12", "$12", "Rp 12", "฿12", "₱12"]);
  assert.deepEqual(written("cents", 12.5), ["RM 12.50", "S$12.50", "$12.50", "Rp 12.50", "฿12.50", "₱12.50"]);
  assert.deepEqual(written("short", 12.5), ["RM 12.50", "S$12.50", "$12.50", "Rp 12.50", "฿12.50", "₱12.50"]);
  assert.deepEqual(written("short", 12), ["RM 12", "S$12", "$12", "Rp 12", "฿12", "₱12"]);
  assert.equal(moneyText(1200, { currency: "IDR" }), "Rp 1,200");
  assert.equal(moneyText(1234567.891, { currency: "USD", style: "cents" }), "$1,234,567.89");
  assert.equal(moneyText(3300.4, { currency: "SGD" }), "S$3,300");
});

test("short is whole within 0.005 of a whole amount, else cents", () => {
  assert.equal(moneyText(12.004, { currency: "SGD", style: "short" }), "S$12");
  assert.equal(moneyText(11.996, { currency: "SGD", style: "short" }), "S$12");
  assert.equal(moneyText(12.006, { currency: "SGD", style: "short" }), "S$12.01");
  assert.equal(moneyText(0.33, { style: "short" }), "RM 0.33");
});

test("a negative keeps its sign where the number writes it, and sen read as cents", () => {
  assert.equal(moneyText(-5), "RM -5");
  assert.equal(senText(18050, { currency: "PHP", style: "short" }), "₱180.50");
  assert.equal(senText(330000, { currency: "THB" }), "฿3,300");
});

test("bind's money formats take the scope's currency, ringgit without one", () => {
  assert.equal(formatValue(21, "rm"), "RM 21");
  assert.equal(formatValue(21, "rm", "SGD"), "S$21");
  assert.equal(formatValue(20.5, "rm2", "USD"), "$20.50");
  assert.equal(formatValue(20.5, "rmShort", "IDR"), "Rp 20.50");
  assert.equal(formatValue(21, "rmShort", "THB"), "฿21");
  assert.equal(formatValue(0.4, "percent", "SGD"), "40%");
  const scope = { now: { left: 21, limit: 33.5 }, currency: "SGD" };
  assert.equal(plainText("**{now.left|rm}** left of {now.limit|rmShort}", scope), "S$21 left of S$33.50");
  assert.deepEqual(fillText("{now.left|rm} left", { now: { left: 21 } }), [{ text: "RM 21 left", bold: false }]);
  assert.equal(bindSummary({ figure: "$now.left", format: "rm", caption: "left today" }, scope).figure, "S$21");
});

test("a currency field writes setup's currencies by their prefix, any other through Intl", () => {
  const field = (currency: string) => ({ type: "currency" as const, options: { currency } });
  // A field's prefix keeps Intl's no-break space ("RM\u00a05.00"); compare on plain spaces.
  const formatField = (v: number, f: ReturnType<typeof field>) => formatFieldRaw(v, f).replace(/\u00a0/g, " ");
  const compactNumber = (v: number, o: { currency: string }) => compactRaw(v, o).replace(/\u00a0/g, " ");
  const shortValue = (v: number, f: ReturnType<typeof field>) => {
    const s = shortRaw(v, f);
    return { short: s.short.replace(/\u00a0/g, " "), full: s.full.replace(/\u00a0/g, " ") };
  };
  assert.equal(formatFieldRaw(5, field("MYR")), "RM\u00a05.00");
  assert.equal(formatField(1234.5, field("MYR")), "RM 1,234.50");
  assert.equal(formatField(1234.5, field("SGD")), "S$1,234.50");
  assert.equal(formatField(-5, field("PHP")), "-₱5.00");
  assert.equal(formatField(5, field("EUR")), "€5.00");
  assert.equal(compactNumber(12_345, { currency: "SGD" }), "S$12K");
  assert.equal(compactNumber(809.4, { currency: "MYR" }), "RM 809");
  assert.deepEqual(shortValue(1234.5, field("USD")), { short: "$1.2K", full: "$1,234.50" });
});

test("setup takes a currency from its choices, ringgit when none is sent, and refuses another in words", () => {
  const sgd = checkAnswers(setup, { ...AINA_ANSWERS, currency: "SGD" });
  assert.ok(sgd.ok);
  assert.equal(sgd.currency, "SGD");
  const none = checkAnswers(setup, AINA_ANSWERS);
  assert.ok(none.ok);
  assert.equal(none.currency, "MYR");
  assert.deepEqual(checkAnswers(setup, { ...AINA_ANSWERS, currency: "EUR" }), { ok: false, step: "salary", error: "Pick one of the currencies." });
  assert.deepEqual(checkAnswers(setup, { ...AINA_ANSWERS, currency: 5 }), { ok: false, step: "salary", error: "Pick one of the currencies." });
  // The step's own words follow the picked currency.
  const refused = (answers: Record<string, unknown>) => {
    const r = checkAnswers(setup, { ...AINA_ANSWERS, ...answers });
    return r.ok ? null : r.error;
  };
  assert.equal(refused({ currency: "SGD", salary: 499 }), "At least S$500 a month.");
  assert.equal(refused({ currency: "IDR", salary: 100_001 }), "No more than Rp 100,000 a month.");
  assert.equal(refused({ currency: "USD", commitments: [{ what: "Gym", amount: 0, day: 1 }] }), "Enter an amount in US dollars.");
});

test("engineStart keeps the picked currency in the engine's state", () => {
  const checked = checkAnswers(setup, { ...AINA_ANSWERS, currency: "SGD" });
  assert.ok(checked.ok);
  assert.equal(engineStart(EXPENSES_V2.engine!, checked, "2026-11-15", () => "s1").state.currency, "SGD");
  assert.equal(setupText("{values.left|rm} left", { values: { left: 1270 }, currency: "SGD" }), "S$1,270 left");
});

test("the tables of an app set up in another currency carry it, their words name its unit", () => {
  assert.deepEqual(inCurrency(EXPENSES_V2.collections, "MYR"), [...EXPENSES_V2.collections]);
  const sgd = inCurrency(EXPENSES_V2.collections, "SGD");
  const amounts = sgd.flatMap((c) => c.fields.filter((f) => f.type === "currency").map((f) => [c.key, f.options?.currency, f.description]));
  assert.ok(amounts.length >= 3);
  for (const [, code, words] of amounts) {
    assert.equal(code, "SGD");
    assert.ok(!String(words).includes("ringgit"), String(words));
  }
  assert.ok(amounts.some(([, , words]) => String(words).endsWith("in Singapore dollars")));
  // The spec itself is left as it is.
  assert.ok(EXPENSES_V2.collections.some((c) => c.fields.some((f) => f.description?.includes("in ringgit"))));
});

test("Home's card, a line's subject and a stored notice come out in the app's currency", () => {
  // RM 9.50 spent today, as the board's poster has it.
  const money = aina({ spending: [...aina().spending, { date: "2026-11-15", amount: 950 }] });
  const sgd = { ...money, state: { ...money.state, currency: "SGD" as const } };
  const now = evaluateApp({ appId: "exp", notify: EXPENSES_NOTIFY, card: EXPENSES_CARD, at: { date: "2026-11-15", time: "09:41" }, tables: {}, reads: {}, money: sgd });
  assert.equal(now.card?.figure, "S$9.50");
  const ringgit = evaluateApp({ appId: "exp", notify: EXPENSES_NOTIFY, card: EXPENSES_CARD, at: { date: "2026-11-15", time: "09:41" }, tables: {}, reads: {}, money });
  assert.equal(ringgit.card?.figure, "RM 9.50");
  const leaving = evaluateApp({ appId: "exp", notify: EXPENSES_NOTIFY, at: { date: "2026-11-25", time: "09:00" }, tables: {}, reads: {}, money: { ...sgd, today: "2026-11-25" } });
  const subjects = leaving.entries.filter((e) => e.rule === "leaving").map((e) => e.subject);
  assert.ok(subjects.includes("To Mum S$300"), subjects.join(", "));
  assert.ok(now.notices.every((n) => !n.text.includes("RM")), now.notices.map((n) => n.text).join(" | "));
  assert.deepEqual(lineRow({ kind: "today", when: "Today", subject: "To Mum S$300", detail: "Leaves today", doneField: null }), { title: "To Mum leaves today", right: "S$300" });
  assert.equal(noticeText({ kind: "row_added", what: "Salary", amount: 330000, currency: "SGD" }), "S$3,300 Salary added");
  assert.equal(noticeText({ kind: "top_up_added", what: null, amount: -20050, currency: "USD" }), "−$200.50 top-up added");
  assert.equal(noticeText({ kind: "row_added", what: "Salary", amount: 330000 }), "RM 3,300 Salary added");
  assert.ok(new RegExp(`^${AMOUNT_PATTERN}$`).test("Rp 1,200"));
});

test("Up next's money items and the change flows' words follow the engine's currency", () => {
  const money = ainaCommands();
  const sgd = { ...money, state: { ...money.state, currency: "SGD" as const } };
  const items = moneyItems({ appSlug: "expenses", appName: "Expenses", now: todayValues(sgd), currency: "SGD" });
  for (const x of items) assert.ok(!`${x.title} ${x.badge} ${x.row.right}`.includes("RM"), `${x.title} ${x.badge} ${x.row.right}`);
  assert.match(sourcesLine(sgd), /^Salary S\$3,300/);
  assert.match(sourcesLine(money), /^Salary RM 3,300/);
  const rent = sgd.commitments[0];
  assert.match(lockedRowSheet(sgd, "commitments", rent.id)?.rows[0][1] ?? "", /^S\$\d/);
  const salary = sgd.sources[0];
  const preview = previewChange(sgd, { kind: "newAmount", sourceId: salary.id, amount: 380000 }, 5);
  assert.deepEqual(preview.tally, [{ label: "Salary", value: "S$3,300 → S$3,800" }]);
});

test("a drawer's amount and Data's column name the field's own currency", () => {
  const amount = { key: "amount", label: "Amount", type: "currency", options: { currency: "SGD" } };
  assert.equal(shownValue(amount, 12.5), "S$12.50");
  assert.equal(shownValue({ ...amount, options: {} }, 12.5, "THB"), "฿12.50");
  assert.equal(shownValue({ ...amount, options: { currency: "MYR" } }, 12.5), "RM 12.50");
  const spending = inCurrency(EXPENSES_V2.collections, "SGD").find((c) => c.key === "expenses")!;
  const model = tableModel(spending.fields as never, spending.data!, [], null);
  assert.ok(model.columns.some((c) => c.label === "Amount (S$)"), model.columns.map((c) => c.label).join(", "));
});
