/** Spoken templates: short, natural amounts, no "RM40.00". */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Candidate } from "../contracts";
import { parseValues } from "../extract/parse";
import { askField, askTable, askWhichValue, confirmChanged, confirmMoved, confirmSaved, sayAmount, speakable, wordCount } from "../router/templates";
import { CLOCK, SCHEMA } from "./fixtures/schema";

const table = (key: string) => SCHEMA.tables.find((t) => t.collectionKey === key)!;

test("amounts are said the way people say them", () => {
  assert.equal(sayAmount(40), "40 ringgit");
  assert.equal(sayAmount(12.5), "12 ringgit 50");
  assert.equal(sayAmount(4.05), "4 ringgit 05");
  assert.equal(sayAmount(0.5), "50 sen");
  assert.equal(sayAmount(12.5, "USD"), "12.50 dollars");
  assert.equal(sayAmount(1, "USD"), "1 dollar");
});

test("confirmations are at most 8 words for every fixture table", () => {
  const samples: Record<string, Record<string, unknown>> = {
    expenses: { amount: 1234.56, category: "food" },
    income: { amount: 4500 },
    workouts: { distance: 5, duration: 30 },
    todos: { title: "call mum about the very long weekend plans" },
    notes: { title: "wifi" },
    grocery_list: { item: "eggs", quantity: 12 },
    reading_log: { pages: 30 },
  };
  for (const [key, data] of Object.entries(samples)) {
    const say = confirmSaved({ table: table(key), data });
    assert.ok(wordCount(say) <= 8, `"${say}" is longer than 8 words`);
    assert.doesNotMatch(say, /RM|\.00/);
  }
  assert.equal(confirmSaved({ table: table("expenses"), data: { amount: 40 } }), "Saved 40 ringgit to Expenses.");
  assert.equal(confirmSaved({ table: table("workouts"), data: { distance: null, duration: 60 } }), "Saved 60 minutes to Workouts.");
  assert.equal(confirmSaved({ table: table("todos"), data: { title: "x" } }), "Saved to To-dos.");
});

test("clarifications and corrections", () => {
  assert.equal(askTable([table("expenses"), table("grocery_list")]), "Expenses or Grocery list?");
  assert.equal(askTable([table("workouts")]), "Save that to Workouts?");
  assert.equal(askTable([{ label: "Expenses", app: { name: "Money" } }, { label: "Expenses", app: { name: "Household" } }]), "Expenses in Money or Household?");
  assert.equal(askTable([]), "Which table should I save that to?");
  assert.equal(askField(table("expenses").fields[0]), "How much was it?");
  assert.equal(confirmChanged(table("expenses"), { amount: 50 }), "Changed to 50 ringgit.");
  assert.equal(confirmChanged(table("expenses"), { category: "transport" }), "Changed to Transport.");
  assert.equal(confirmMoved(table("grocery_list")), "Moved to Grocery list.");
  for (const s of [askTable([table("expenses"), table("grocery_list")]), confirmChanged(table("expenses"), { amount: 50 })]) assert.ok(wordCount(s) <= 8);
});

test("nothing spoken contains RM, MYR or a currency symbol (Qwen TTS reads RM12 as \"R M twelve\")", () => {
  const amounts = (text: string) => parseValues(text, CLOCK).candidates.filter((c): c is Candidate => c.role === "amount");
  const spoken = [
    confirmSaved({ table: table("expenses"), data: { amount: 12 } }),
    confirmSaved({ table: table("income"), data: { amount: 4500.5 } }),
    confirmChanged(table("expenses"), { amount: 15.2 }),
    askWhichValue("amount", amounts("RM12 and RM40")),
    askWhichValue("amount", amounts("$12 and $40"), "USD"),
    askWhichValue("date", parseValues("yesterday or kelmarin", CLOCK).candidates),
    speakable("grab ke office RM15"),
    speakable("coffee $4.50 and rm 12.50, MYR 5"),
    sayAmount(12, "XYZ"),
  ];
  for (const s of spoken) assert.doesNotMatch(s, /\bRM|MYR|[$€£¥]/i, `"${s}" would be read badly by TTS`);
  assert.equal(speakable("grab ke office RM15"), "grab ke office 15 ringgit");
  assert.equal(speakable("rm 12.50"), "12 ringgit 50");
  assert.equal(askWhichValue("amount", amounts("RM12 and RM40")), "Was it 12 ringgit or 40 ringgit?");
});
