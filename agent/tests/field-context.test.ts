/**
 * A column's context (src/lib/ai/field-context.ts, PROMPTS-FIELD-CONTEXT): the line the model writes is cleaned to one
 * stored line, a failed or empty reply falls back to the label so a context is never empty, the writer is told the
 * table, its other columns and the money's currency, and the prompt carries no example app or domain. Also the PATCH
 * body check of /api/collections/[id]/fields/[fieldId] (route-checks fieldContextInput). No database, no model.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

// The writer imports the database client, which reads DATABASE_URL when loaded; nothing here connects.
process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";

const load = () => import("@/lib/ai/field-context");

const table = {
  app: { name: "Ledger", description: "Money in and out" },
  table: { label: "Bills", description: "Bills to pay each month" },
  fields: [
    { id: "f1", label: "Bill", type: "text" as const, options: {} },
    { id: "f2", label: "Amount", type: "currency" as const, options: {} },
    { id: "f3", label: "Due", type: "date" as const, options: {} },
  ],
  tenant: { currency: "MYR", locale: "en-MY" },
};

describe("writeFieldContext", () => {
  test("keeps the model's line, cleaned to one line without quotes or a full stop", async () => {
    const { writeFieldContext, contextInput } = await load();
    const input = contextInput(table, table.fields[2]);
    assert.equal(await writeFieldContext(input, async () => '"Day the bill is due."\nSecond line'), "Day the bill is due");
  });

  test("falls back to the label when the model fails or writes nothing", async () => {
    const { writeFieldContext, contextInput } = await load();
    const input = contextInput(table, table.fields[1]);
    const warn = console.warn;
    console.warn = () => {};
    try {
      assert.equal(await writeFieldContext(input, async () => Promise.reject(new Error("timeout"))), "Amount");
    } finally {
      console.warn = warn;
    }
    assert.equal(await writeFieldContext(input, async () => "  ..  "), "Amount");
  });

  test("never stores more than 200 characters", async () => {
    const { writeFieldContext, contextInput, FIELD_CONTEXT_MAX } = await load();
    const line = await writeFieldContext(contextInput(table, table.fields[0]), async () => "x".repeat(400));
    assert.equal(line.length, FIELD_CONTEXT_MAX);
  });
});

describe("what the writer is told", () => {
  test("the table, its other columns (not the column itself) and the money's currency by name", async () => {
    const { contextInput } = await load();
    const { fieldContextUserPrompt } = await import("@/prompts/PROMPTS-FIELD-CONTEXT/WRITE/user");
    const input = contextInput(table, table.fields[1]);
    assert.deepEqual(input.others.map((o) => o.label), ["Bill", "Due"]);
    assert.match(input.currency ?? "", /\(MYR\)$/);
    const prompt = fieldContextUserPrompt(input);
    assert.match(prompt, /^App: Ledger \(Money in and out\)$/m);
    assert.match(prompt, /^Table: Bills \(Bills to pay each month\)$/m);
    assert.match(prompt, /^Column to describe: Amount, type Amount \(currency\); currency: .+\(MYR\)$/m);
    assert.match(prompt, /^The table's other columns: Bill \(Text\), Due \(Date\)$/m);
  });

  test("a new column (no id yet) sees every existing column; a choice column lists its choices", async () => {
    const { contextInput } = await load();
    const { fieldContextUserPrompt } = await import("@/prompts/PROMPTS-FIELD-CONTEXT/WRITE/user");
    const input = contextInput(table, { label: "Status", type: "select", options: { choices: [{ value: "paid", label: "Paid" }, { value: "unpaid", label: "Unpaid" }] } });
    assert.equal(input.others.length, 3);
    assert.equal(input.currency, undefined);
    assert.match(fieldContextUserPrompt(input), /choices: Paid, Unpaid/);
  });

  test("the system prompt states rules only: no example app, item or currency", async () => {
    const { FIELD_CONTEXT_SYSTEM_PROMPT } = await import("@/prompts/PROMPTS-FIELD-CONTEXT/WRITE/system");
    for (const word of ["ringgit", "RM", "MYR", "nasi", "gym", "bill", "expense", "e.g."]) {
      assert.ok(!new RegExp(`\\b${word}\\b`, "i").test(FIELD_CONTEXT_SYSTEM_PROMPT), `the system prompt names "${word}"`);
    }
  });
});

describe("PATCH /api/collections/[id]/fields/[fieldId] body", () => {
  test("takes { description } only, blank included (written for the person)", async () => {
    const { fieldContextInput } = await import("@/lib/route-checks");
    assert.deepEqual(fieldContextInput({ description: "Who the bill is from" }), { ok: true, description: "Who the bill is from" });
    assert.deepEqual(fieldContextInput({ description: "" }), { ok: true, description: "" });
    assert.deepEqual(fieldContextInput({ description: "   " }), { ok: true, description: "   " });
  });

  test("refuses a name, type or key change, a long context, and anything that is not a context", async () => {
    const { fieldContextInput } = await import("@/lib/route-checks");
    for (const body of [{ description: "x", label: "Renamed" }, { type: "number" }, { key: "other" }]) {
      assert.deepEqual(fieldContextInput(body), { ok: false, error: "Only a column's context can be changed." }, JSON.stringify(body));
    }
    assert.deepEqual(fieldContextInput({ description: "x".repeat(201) }), { ok: false, error: "A column's context can be at most 200 characters." });
    for (const body of [null, {}, { description: 5 }, [], "text"]) {
      assert.deepEqual(fieldContextInput(body), { ok: false, error: "Send the column's context as description." }, JSON.stringify(body));
    }
  });
});
