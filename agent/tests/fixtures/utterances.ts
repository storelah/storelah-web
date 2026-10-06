/**
 * Labelled utterances for the router: what a person says (typed or transcribed), with the conversation state when it
 * matters (a pending question, the last saved entry) and what should happen. The live eval (agent/tests/eval.ts) runs
 * all of them through parse → Jev → decideRoute against the fixture schema; unit tests use a few with synthetic answers.
 *
 * `table` is a collection key of fixtures/schema.ts (or "none_fits"); omitted where any table is acceptable (an open
 * clarification). `fields` lists only values that are deterministic or that Jev should get right; text fields are not
 * checked. Today in every case is Monday 2026-10-05, Asia/Kuala_Lumpur.
 */
import type { CorrectionKind, Intent, PendingRecord, TurnState } from "../../contracts";
import { NOW, SCHEMA, TODAY, tableKeyOf } from "./schema";

export type Expectation = {
  intent: Intent;
  table?: string;
  route: "save" | "clarify" | "correct" | "llm";
  correction?: CorrectionKind;
  fields?: Record<string, unknown>;
};

export type Utterance = {
  id: string;
  category: string;
  text: string;
  context?: { pending?: PendingRecord; last?: TurnState["last"] };
  expect: Expectation;
};

const YESTERDAY = "2026-10-04";

/** A pending clarification: either on a known table with missing fields, or between offered tables. */
function pending(transcript: string, question: string, opts: { table?: string; offered?: string[]; missing?: string[]; data?: Record<string, unknown> }): PendingRecord {
  const tableKey = opts.table ? tableKeyOf(opts.table) : null;
  const t = SCHEMA.tables.find((x) => x.key === tableKey);
  return {
    turnId: "pending-turn",
    transcript,
    tableKey,
    candidateKeys: opts.table ? [tableKeyOf(opts.table)] : (opts.offered ?? []).map(tableKeyOf),
    data: opts.data ?? (t ? Object.fromEntries(t.fields.map((f) => [f.key, null])) : {}),
    missing: opts.missing ?? [],
    question,
    createdAt: Date.parse(NOW),
  };
}

const lastExpense: TurnState["last"] = { recordId: "rec-last-expense", tableKey: tableKeyOf("expenses"), data: { amount: 40, category: "food", payment_method: null, note: "lunch", date: TODAY } };

export const UTTERANCES: Utterance[] = [
  // ---------- Expenses ----------
  { id: "exp-1", category: "expense", text: "lunch twelve bucks lah", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 12, category: "food" } } },
  { id: "exp-2", category: "malay", text: "makan tengah hari 12 ringgit", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 12, category: "food" } } },
  { id: "exp-3", category: "malay", text: "grab ke office RM15", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 15, category: "transport" } } },
  { id: "exp-4", category: "malay", text: "beli barang dapur 45 hinggit semalam", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 45, date: YESTERDAY, category: "groceries" } } },
  { id: "exp-5", category: "expense", text: "petrol 80 ringgit", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 80, category: "transport" } } },
  { id: "exp-6", category: "filler", text: "uh I spent like 25 ringgit on a movie ticket", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 25 } } },
  { id: "exp-7", category: "expense", text: "electricity bill RM 132.50", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 132.5, category: "bills" } } },
  { id: "exp-8", category: "expense", text: "kopi 4.50 cash", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 4.5, payment_method: "cash" } } },
  { id: "exp-9", category: "expense", text: "paid 60 for a haircut with card", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 60, payment_method: "card" } } },
  { id: "exp-10", category: "malay", text: "nasi lemak lima ringgit", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 5, category: "food" } } },
  { id: "exp-11", category: "expense", text: "touch n go reload fifty ringgit", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 50 } } },
  { id: "exp-12", category: "expense", text: "dinner yesterday 38 ringgit with grabpay", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 38, date: YESTERDAY, category: "food", payment_method: "ewallet" } } },
  { id: "exp-13", category: "expense", text: "shopee order RM89 for a phone case", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 89, category: "shopping" } } },
  { id: "exp-14", category: "expense", text: "parking 3 ringgit", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 3, category: "transport" } } },
  { id: "exp-15", category: "malay", text: "toll dua puluh ringgit", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 20, category: "transport" } } },
  { id: "exp-16", category: "malay", text: "teh tarik satu ringgit lima puluh sen", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 1.5, category: "food" } } },
  { id: "exp-17", category: "filler", text: "uhh so um, yesterday I, like, paid the water bill, 28 ringgit", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 28, date: YESTERDAY, category: "bills" } } },
  { id: "exp-18", category: "slang", text: "bro just spent 9 bucks on bubble tea", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 9, category: "food" } } },
  { id: "exp-19", category: "slang", text: "wah today makan besar, dinner at the hotel 120 ringgit", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 120, category: "food" } } },
  { id: "exp-20", category: "expense", text: "five hundred ringgit rent", expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 500, category: "bills" } } },

  // ---------- Income ----------
  { id: "inc-1", category: "income", text: "got my salary 4500 ringgit", expect: { intent: "ingest", table: "income", route: "save", fields: { amount: 4500, source: "salary" } } },
  { id: "inc-2", category: "income", text: "freelance payment came in, RM800", expect: { intent: "ingest", table: "income", route: "save", fields: { amount: 800, source: "freelance" } } },
  { id: "inc-3", category: "income", text: "refund from lazada 35 ringgit", expect: { intent: "ingest", table: "income", route: "save", fields: { amount: 35, source: "refund" } } },
  { id: "inc-4", category: "malay", text: "dapat duit raya dari makcik 50 ringgit", expect: { intent: "ingest", table: "income", route: "save", fields: { amount: 50, source: "gift" } } },

  // ---------- Workouts ----------
  { id: "wo-1", category: "malay", text: "lari 5km pagi tadi", expect: { intent: "ingest", table: "workouts", route: "save", fields: { distance: 5, type: "run", date: TODAY } } },
  { id: "wo-2", category: "malay", text: "gym leg day sejam", expect: { intent: "ingest", table: "workouts", route: "save", fields: { duration: 60, type: "gym" } } },
  { id: "wo-3", category: "workout", text: "ran a 10k this morning in 55 minutes", expect: { intent: "ingest", table: "workouts", route: "save", fields: { distance: 10, duration: 55, type: "run" } } },
  { id: "wo-4", category: "malay", text: "swim 30 minit", expect: { intent: "ingest", table: "workouts", route: "save", fields: { duration: 30, type: "swim" } } },
  { id: "wo-5", category: "workout", text: "cycled 25 km on saturday", expect: { intent: "ingest", table: "workouts", route: "save", fields: { distance: 25, type: "cycle", date: "2026-10-03" } } },
  { id: "wo-6", category: "workout", text: "chest day at the gym, 45 minutes", expect: { intent: "ingest", table: "workouts", route: "save", fields: { duration: 45, type: "gym" } } },
  { id: "wo-7", category: "malay", text: "jogging 3 km 20 minit petang tadi", expect: { intent: "ingest", table: "workouts", route: "save", fields: { distance: 3, duration: 20, type: "run" } } },

  // ---------- To-dos ----------
  { id: "todo-1", category: "todo", text: "remind me to call mum tomorrow", expect: { intent: "ingest", table: "todos", route: "save", fields: { due: "2026-10-06" } } },
  { id: "todo-2", category: "todo", text: "I need to submit the tax form by friday, high priority", expect: { intent: "ingest", table: "todos", route: "save", fields: { due: "2026-10-09", priority: "high" } } },
  { id: "todo-3", category: "todo", text: "add renew roadtax to my to-dos", expect: { intent: "ingest", table: "todos", route: "save" } },
  { id: "todo-4", category: "malay", text: "kena bayar bil astro esok", expect: { intent: "ingest", table: "todos", route: "save", fields: { due: "2026-10-06" } } },
  { id: "todo-5", category: "todo", text: "I want to clean the aircon filter this weekend, low priority", expect: { intent: "ingest", table: "todos", route: "save", fields: { priority: "low" } } },

  // ---------- Notes ----------
  { id: "note-1", category: "note", text: "note: wifi password for the office is on the fridge", expect: { intent: "ingest", table: "notes", route: "save" } },
  { id: "note-2", category: "note", text: "idea for the blog, write about mamak food in KL", expect: { intent: "ingest", table: "notes", route: "save" } },
  { id: "note-3", category: "malay", text: "simpan nota, kereta parking level 3 zone B", expect: { intent: "ingest", table: "notes", route: "save" } },

  // ---------- Grocery list ----------
  { id: "gro-1", category: "grocery", text: "add eggs and milk to the grocery list", expect: { intent: "ingest", table: "grocery_list", route: "save" } },
  { id: "gro-2", category: "grocery", text: "need to buy 2 kg chicken", expect: { intent: "ingest", table: "grocery_list", route: "save", fields: { quantity: 2 } } },
  { id: "gro-3", category: "malay", text: "nak beli beras sekilo", expect: { intent: "ingest", table: "grocery_list", route: "save", fields: { quantity: 1 } } },
  { id: "gro-4", category: "grocery", text: "we're out of dish soap", expect: { intent: "ingest", table: "grocery_list", route: "save" } },

  // ---------- Reading ----------
  { id: "read-1", category: "reading", text: "read 30 pages of Atomic Habits", expect: { intent: "ingest", table: "reading_log", route: "save", fields: { pages: 30 } } },
  { id: "read-2", category: "malay", text: "baca buku Hujan Pagi tadi malam", expect: { intent: "ingest", table: "reading_log", route: "save" } },

  // ---------- Queries ----------
  { id: "q-1", category: "query", text: "how much did I spend on food this week", expect: { intent: "query", route: "llm" } },
  { id: "q-2", category: "query", text: "berapa belanja semalam", expect: { intent: "query", route: "llm" } },
  { id: "q-3", category: "query", text: "what's on my to-do list", expect: { intent: "query", route: "llm" } },
  { id: "q-4", category: "query", text: "how many km did I run this month", expect: { intent: "query", route: "llm" } },
  { id: "q-5", category: "query", text: "when did I last go to the gym", expect: { intent: "query", route: "llm" } },

  // ---------- Entry + question ----------
  { id: "mix-1", category: "mixed", text: "lunch 15 ringgit, how much have I spent today?", expect: { intent: "ingest_and_query", table: "expenses", route: "save", fields: { amount: 15 } } },
  { id: "mix-2", category: "mixed", text: "log a 5km run, how many runs this month?", expect: { intent: "ingest_and_query", table: "workouts", route: "save", fields: { distance: 5, type: "run" } } },

  // ---------- Corrections of the last saved expense (40 ringgit lunch) ----------
  { id: "cor-1", category: "correction", text: "no it was 50", context: { last: lastExpense }, expect: { intent: "correction", route: "correct", correction: "change_value", fields: { amount: 50 } } },
  { id: "cor-2", category: "correction", text: "undo that", context: { last: lastExpense }, expect: { intent: "correction", route: "correct", correction: "undo" } },
  { id: "cor-3", category: "correction", text: "that should go in income, not expenses", context: { last: lastExpense }, expect: { intent: "correction", table: "income", route: "correct", correction: "move_table" } },
  { id: "cor-4", category: "malay", text: "padam yang tadi", context: { last: lastExpense }, expect: { intent: "correction", route: "correct", correction: "undo" } },
  { id: "cor-5", category: "correction", text: "actually it was yesterday", context: { last: lastExpense }, expect: { intent: "correction", route: "correct", correction: "change_value", fields: { date: YESTERDAY } } },
  { id: "cor-6", category: "malay", text: "salah, 15 ringgit", context: { last: lastExpense }, expect: { intent: "correction", route: "correct", correction: "change_value", fields: { amount: 15 } } },
  { id: "cor-7", category: "correction", text: "move it to the grocery list", context: { last: lastExpense }, expect: { intent: "correction", table: "grocery_list", route: "correct", correction: "move_table" } },
  { id: "cor-8", category: "correction", text: "no wait, cancel that", context: { last: lastExpense }, expect: { intent: "correction", route: "correct", correction: "undo" } },
  { id: "cor-9", category: "correction", text: "the category should be transport", context: { last: lastExpense }, expect: { intent: "correction", route: "correct", correction: "change_value", fields: { category: "transport" } } },

  // ---------- Ambiguous ----------
  { id: "amb-1", category: "ambiguous", text: "40", expect: { intent: "ingest", route: "clarify" } },
  { id: "amb-2", category: "ambiguous", text: "bought stuff", expect: { intent: "ingest", route: "clarify" } },
  { id: "amb-3", category: "ambiguous", text: "spent money at the pasar", expect: { intent: "ingest", table: "expenses", route: "clarify" } },
  { id: "amb-4", category: "ambiguous", text: "12 ringgit and 40 ringgit", expect: { intent: "ingest", table: "expenses", route: "clarify" } },

  // ---------- Answers to a pending question ----------
  {
    id: "pend-1",
    category: "pending",
    text: "twelve ringgit",
    context: { pending: pending("lunch at the mamak", "How much was it?", { table: "expenses", missing: ["amount"], data: { amount: null, category: "food", payment_method: null, note: "lunch at the mamak", date: TODAY } }) },
    expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 12, category: "food" } },
  },
  {
    id: "pend-2",
    category: "pending",
    text: "expenses",
    context: { pending: pending("eggs 8 ringgit", "Expenses or Grocery list?", { offered: ["expenses", "grocery_list"] }) },
    expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 8 } },
  },
  {
    id: "pend-3",
    category: "pending",
    text: "the first one",
    context: { pending: pending("eggs 8 ringgit", "Expenses or Grocery list?", { offered: ["expenses", "grocery_list"] }) },
    expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 8 } },
  },
  {
    id: "pend-4",
    category: "pending",
    text: "how much did I spend this week?",
    context: { pending: pending("lunch at the mamak", "How much was it?", { table: "expenses", missing: ["amount"] }) },
    expect: { intent: "query", route: "llm" },
  },
  {
    id: "pend-5",
    category: "pending",
    text: "yes",
    context: { pending: pending("45 minutes swim", "Save that to Workouts?", { offered: ["workouts"] }) },
    expect: { intent: "ingest", table: "workouts", route: "save", fields: { duration: 45 } },
  },
  {
    id: "pend-6",
    category: "pending",
    text: "lima belas",
    context: { pending: pending("parking", "How much was it?", { table: "expenses", missing: ["amount"] }) },
    expect: { intent: "ingest", table: "expenses", route: "save", fields: { amount: 15 } },
  },

  // ---------- Chatter ----------
  { id: "oth-1", category: "other", text: "hello can you hear me", expect: { intent: "other", route: "llm" } },
  { id: "oth-2", category: "other", text: "thanks", expect: { intent: "other", route: "llm" } },
  { id: "oth-3", category: "other", text: "okay lah", expect: { intent: "other", route: "llm" } },
];

/** The TurnState an utterance is evaluated in. */
export function turnFor(u: Utterance, history: TurnState["history"] = []): TurnState {
  const p = u.context?.pending ?? null;
  const h = [...history];
  // The exchange that produced the context, as the worker's history would hold it.
  if (u.context?.last) h.push({ role: "user", text: "lunch forty ringgit" }, { role: "agent", text: "Saved 40 ringgit to Expenses." });
  if (p) h.push({ role: "user", text: p.transcript }, { role: "agent", text: p.question });
  return { turnId: `turn-${u.id}`, transcript: u.text, source: "text", history: h, pending: p, last: u.context?.last ?? null, today: TODAY, now: NOW };
}
