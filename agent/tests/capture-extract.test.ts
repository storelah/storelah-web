/**
 * EXTRACT reads every capture (src/lib/ingest/read-entry.ts, src/lib/ai/pipeline.ts): the transcript reaches it as it
 * was heard or typed, with each field's context in the prompt and in the schema; no row is ever built by a rule; the
 * reading started on the pre-decision guess is used when DECIDE chose that table and discarded otherwise; the number
 * re-check asks the same EXTRACT call again; an unusable answer holds the entry in its table with every field empty;
 * a field with no context gets one (ensureFieldContexts) only when one is blank.
 *
 * The model calls are stood in for (pipeline.ts captureModels): no network. The pipeline part needs a migrated
 * throwaway Postgres (TEST_DATABASE_URL, see tenant-isolation.test.ts) and is skipped without one.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
process.env.DATABASE_URL = url ?? process.env.DATABASE_URL ?? "postgres://unused@127.0.0.1:1/unused";
process.env.DASHSCOPE_API_KEY ??= "test-key-unused";
process.env.CAPTURE_LOG = "off";

const { extractRequest, hasBlankContext, readEntry, readOnWinner, speculate, unreadHold, withContexts } = await import("@/lib/ingest/read-entry");
const { InvalidModelOutputError } = await import("@/lib/ai/model-output");
const { NUMBER_CHECK_NOTE } = await import("@/lib/ingest/verify");
const { UNREAD_NOTE } = await import("@storelah/shared/capture/held-reason");
const { captureConfig } = await import("@/lib/ingest/config");
const { env } = await import("@/lib/env");

type Row = Record<string, unknown>;
const NASI = "Three ringgit I spend on nasi lemak";
const field = (key: string, label: string, type: string, description: string, options: Record<string, unknown> = {}) =>
  ({ id: `f-${key}`, tenantId: "t", collectionId: "c", key, label, type, options, description, required: false, position: 0 }) as never;
const EXPENSES = {
  id: "c-expenses",
  label: "Expenses",
  description: "What I spend",
  fields: [field("item", "Item", "text", "What was bought"), field("amount", "Amount", "currency", "How much it cost"), field("date", "Date", "date", "When it was bought", { defaultNow: true })],
};
const read = (entries: Row[]) => ({ entries, ms: 5, attempts: 1 });

describe("the EXTRACT request", () => {
  test("the transcript goes in as it was said, and the field's context is in the prompt and in its schema property", () => {
    const req = extractRequest(NASI, EXPENSES, "2026-10-21T12:00:00+08:00", { currency: "MYR", locale: "en-MY" });
    assert.ok(req.prompt.includes(`Entry: """${NASI}"""`), "the raw transcript, not a rewrite");
    assert.match(req.prompt, /- item \(text\): Item\. What was bought/);
    const item = (req.schema as { properties: { entries: { items: { properties: Record<string, { description: string }> } } } }).properties.entries.items.properties.item;
    assert.equal(item.description, "Item. What was bought");
    assert.match(req.system, /The description is the field's meaning/);
    assert.match(req.system, /spend on, spent on, paid for/);
  });

  test("the person's earlier entries (or the re-check's note) follow the user prompt", () => {
    const req = extractRequest(NASI, EXPENSES, "2026-10-21T12:00:00+08:00", { currency: "MYR", locale: "en-MY" }, "Earlier entries: …");
    assert.ok(req.prompt.endsWith("\n\nEarlier entries: …"));
  });
});

describe("field contexts, lazily", () => {
  test("every field has a context: no call", async () => {
    let calls = 0;
    const out = await withContexts(EXPENSES, async () => (calls++, []));
    assert.equal(calls, 0);
    assert.equal(out, EXPENSES);
    assert.equal(hasBlankContext(EXPENSES.fields), false);
  });

  test("a blank context: ensureFieldContexts is called once and its fields are used", async () => {
    const blank = { ...EXPENSES, fields: [field("item", "Item", "text", ""), ...EXPENSES.fields.slice(1)] };
    const asked: string[] = [];
    const out = await withContexts(blank, async (id) => (asked.push(id), EXPENSES.fields));
    assert.deepEqual(asked, ["c-expenses"]);
    assert.equal((out.fields[0] as { description: string }).description, "What was bought");
  });

  test("a table that is gone (no fields back) is read as it is", async () => {
    const blank = { ...EXPENSES, fields: [field("item", "Item", "text", " ")] };
    assert.equal(await withContexts(blank, async () => []), blank);
  });
});

describe("speculation", () => {
  const OTHER = { id: "c-other" };
  test("hit: the reading started on the guess is the one used, EXTRACT is not asked again", async () => {
    const tables: string[] = [];
    const run = async (c: { id: string }) => (tables.push(c.id), read([{ item: "nasi lemak" }]));
    const spec = speculate(EXPENSES, run);
    const got = await readOnWinner(EXPENSES, spec, run);
    assert.equal(got.path, "llm-speculative");
    assert.equal(got.discarded, false);
    assert.deepEqual(tables, ["c-expenses"]);
  });

  test("miss: the guess's reading is discarded and EXTRACT reads the winner", async () => {
    const tables: string[] = [];
    const run = async (c: { id: string }) => (tables.push(c.id), read([{ item: c.id }]));
    const spec = speculate<{ id: string }>(OTHER, run);
    const got = await readOnWinner<{ id: string }>(EXPENSES, spec, run);
    assert.equal(got.path, "llm");
    assert.equal(got.discarded, true);
    assert.deepEqual(tables, ["c-other", "c-expenses"]);
    assert.deepEqual((got.first as { entries: Row[] }).entries, [{ item: "c-expenses" }]);
  });

  test("no guess: nothing starts, EXTRACT reads the winner", async () => {
    assert.equal(speculate(null, async () => read([])), null);
    const got = await readOnWinner(EXPENSES, null, async () => read([{ item: "x" }]));
    assert.deepEqual([got.path, got.discarded], ["llm", false]);
  });

  test("a failed speculative reading is kept as its error, never thrown before it is used", async () => {
    const spec = speculate(EXPENSES, async () => {
      throw new Error("boom");
    });
    const got = await readOnWinner(EXPENSES, spec, async () => read([]));
    assert.ok(got.first instanceof Error);
  });
});

describe("readEntry", () => {
  test("rows come back exactly as the model returned them", async () => {
    const rows = [{ item: "spend on nasi lemak", amount: 3 }];
    const got = await readEntry(read(rows), () => [], async () => assert.fail("not asked again"));
    assert.ok(got.read);
    assert.deepEqual(got.rows, rows);
    assert.equal(got.numbers, null);
  });

  test("a flagged reading is asked once more with the number check's note; still flagged, it is kept and held", async () => {
    const notes: string[] = [];
    const got = await readEntry(
      read([{ amount: 30 }]),
      () => [{ kind: "unsaid", field: "amount", value: 30 }],
      async (note) => (notes.push(note), read([{ amount: 31 }])),
    );
    assert.equal(notes.length, 1);
    assert.ok(notes[0].startsWith(NUMBER_CHECK_NOTE));
    assert.match(notes[0], /These numbers were not said: 30\./);
    assert.ok(got.read);
    assert.deepEqual(got.rows, [{ amount: 31 }]);
    assert.equal(got.numbers?.held, true);
    assert.equal(got.attempts, 2);
  });

  test("an unusable answer is no reading; a provider error is thrown so the job retries", async () => {
    assert.deepEqual(await readEntry(new InvalidModelOutputError("bad"), () => [], async () => read([])), { read: false });
    await assert.rejects(readEntry(new Error("503"), () => [], async () => read([])), /503/);
  });

  test("an unread entry is held with every field empty and the note the apps show", () => {
    const held = unreadHold({ model: "jev" });
    assert.deepEqual(held, { status: "needs_confirmation", decision: { model: "jev", unfilled: "extract_failed" }, entries: [], error: UNREAD_NOTE });
    assert.equal(UNREAD_NOTE, "Couldn't read this one, fill it in.");
  });
});

test("the number re-check has no model of its own: QWEN_MODEL_RECHECK is gone", () => {
  process.env.QWEN_MODEL_RECHECK = "some-stronger-model";
  try {
    assert.equal("recheckModel" in captureConfig(), false);
    assert.equal("recheckModel" in env.dashscope(), false);
  } finally {
    delete process.env.QWEN_MODEL_RECHECK;
  }
});

describe("runCapture with the models stood in for (database)", { skip }, () => {
  type Lib = Awaited<ReturnType<typeof load>>;
  async function load() {
    const [{ db, withTenant }, t, drizzle, pipeline, apps, cache] = await Promise.all([
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("@/lib/ai/pipeline"),
      import("@/lib/apps"),
      import("@/lib/ingest/schema-cache"),
    ]);
    return { db, withTenant, t, ...drizzle, pipeline, apps, cache };
  }
  let lib: Lib;
  let tenantId: string;
  let expensesId: string;
  let notesId: string;
  type Models = Lib["pipeline"]["captureModels"];
  let real: Models;
  type Call = { transcript: string; table: string; fields: { key: string; description: string }[]; context: string | null };
  let calls: Call[];

  before(async () => {
    lib = await load();
    const { db, withTenant, t } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name: "extract test" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
    await withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(t.apps).values({ tenantId, slug: `money-${randomUUID().slice(0, 8)}`, name: "Money", prompt: "money" }).returning({ id: t.apps.id });
      const [expenses] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "expenses", label: "Expenses", description: "What I spend" }).returning({ id: t.collections.id });
      const [notes] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "notes", label: "Notes", description: "Things to remember", position: 1 }).returning({ id: t.collections.id });
      expensesId = expenses.id;
      notesId = notes.id;
      await tx.insert(t.fields).values([
        { tenantId, collectionId: expenses.id, key: "item", label: "Item", description: "What was bought", type: "text", position: 0 },
        { tenantId, collectionId: expenses.id, key: "amount", label: "Amount", description: "How much it cost", type: "currency", options: { currency: "MYR" }, position: 1 },
        { tenantId, collectionId: notes.id, key: "text", label: "Text", description: "The note", type: "text", position: 0 },
      ]);
    });
    real = { ...lib.pipeline.captureModels };
  });

  after(async () => {
    Object.assign(lib.pipeline.captureModels, real);
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  /** Stands in for DECIDE (Jev sure of `winner`) and EXTRACT (`answer` per call), recording what EXTRACT was sent. */
  function stub(winner: () => string, answer: (call: Call, n: number) => Row[] | Error, contexts?: Models["fieldContexts"]) {
    calls = [];
    const models = lib.pipeline.captureModels;
    models.decide = async (_transcript, apps) => {
      const tables = apps.flatMap((a) => a.tables);
      const key = tables.find((x) => x.col.id === winner())!.key;
      const probabilities = Object.fromEntries([...tables.map((x) => [x.key, x.key === key ? 0.97 : 0.01] as const), ["none_of_these", 0.01]]);
      return { answers: { route: { choice: key, probabilities, confidence: 0.97 } }, model: "jev-stub", ms: 1 };
    };
    models.extract = async (transcript, table, _now, _locale, context) => {
      const call = { transcript, table: table.label, fields: table.fields.map((f) => ({ key: f.key, description: f.description })), context: context ?? null };
      calls.push(call);
      const out = answer(call, calls.length);
      if (out instanceof Error) throw out;
      return { entries: out, ms: 3, attempts: 1 };
    };
    models.fieldContexts = contexts ?? (async () => assert.fail("no field is blank: ensureFieldContexts is not called"));
  }
  const capture = (text: string) => lib.pipeline.runCapture({ tenantId, kind: "text", text, persist: false });

  test("the nasi lemak entry reaches EXTRACT raw, with the Item context, and is saved as EXTRACT read it (no fast-path row)", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(() => expensesId, () => [{ item: "nasi lemak", amount: 3 }]);
    const { capture: cap } = await capture(NASI);
    assert.equal(calls.length, 1, "EXTRACT ran once: on the guess, which DECIDE chose");
    assert.equal(calls[0].transcript, NASI);
    assert.equal(calls[0].table, "Expenses");
    assert.deepEqual(calls[0].fields.find((f) => f.key === "item"), { key: "item", description: "What was bought" });
    assert.equal(cap.status, "saved");
    assert.equal(cap.transcript, NASI);
    assert.deepEqual(cap.entries, [{ item: "nasi lemak", amount: 3 }]);
    const d = cap.decision as Record<string, unknown>;
    assert.equal(d.extractPath, "llm-speculative");
    assert.equal(d.read, undefined, "no rewritten reading of the transcript");
    assert.equal(cap.timings.extractOverlapped, 1);
    assert.deepEqual(cap.extraction, { entries: [{ item: "nasi lemak", amount: 3 }] });
  });

  test("whatever EXTRACT returns is what is saved: no rule trims or replaces its text", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(() => expensesId, () => [{ item: "spend on nasi lemak", amount: 3 }]);
    const { capture: cap } = await capture(NASI);
    assert.deepEqual(cap.entries, [{ item: "spend on nasi lemak", amount: 3 }]);
  });

  test("speculation miss: the guess's reading is discarded and EXTRACT reads the table DECIDE chose", async () => {
    lib.cache.rememberLastTable(tenantId, notesId);
    stub(() => expensesId, (call) => (call.table === "Notes" ? [{ text: NASI }] : [{ item: "nasi lemak", amount: 3 }]));
    const { capture: cap } = await capture(NASI);
    assert.deepEqual(calls.map((c) => c.table), ["Notes", "Expenses"]);
    assert.equal(cap.status, "saved");
    assert.equal(cap.collectionId, expensesId);
    assert.deepEqual(cap.entries, [{ item: "nasi lemak", amount: 3 }]);
    assert.equal((cap.decision as Record<string, unknown>).extractPath, "llm");
    assert.equal(cap.timings.extractDiscarded, 1);
  });

  test("the number re-check asks the same EXTRACT again with the note, and the second reading is saved", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(() => expensesId, (_c, n) => (n === 1 ? [{ item: "nasi lemak", amount: 30 }] : [{ item: "nasi lemak", amount: 3 }]));
    const { capture: cap } = await capture(NASI);
    assert.equal(calls.length, 2);
    assert.ok(calls[1].context?.includes(NUMBER_CHECK_NOTE), "the second call carries the check's note");
    assert.match(calls[1].context ?? "", /These numbers were not said: 30\./);
    assert.equal(cap.status, "saved");
    assert.deepEqual(cap.entries, [{ item: "nasi lemak", amount: 3 }]);
    assert.deepEqual((cap.decision as Record<string, unknown>).numberCheck, { kinds: ["unsaid"], held: false });
  });

  test("an unusable answer holds the routed entry in its table with every field empty and UNREAD_NOTE", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(() => expensesId, () => new InvalidModelOutputError("Model output failed validation after 2 attempts"));
    const { capture: cap } = await capture(NASI);
    assert.equal(cap.status, "needs_confirmation");
    assert.equal(cap.collectionId, expensesId);
    assert.deepEqual(cap.entries, []);
    assert.equal((cap.decision as Record<string, unknown>).unfilled, "extract_failed");
    assert.equal(cap.error, UNREAD_NOTE);
  });

  test("an answer with nothing usable in it is held the same way, never a guessed row", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(() => expensesId, () => [{ item: null, amount: null }]);
    const { capture: cap } = await capture(NASI);
    assert.equal(cap.status, "needs_confirmation");
    assert.deepEqual(cap.entries, []);
    assert.equal(cap.error, UNREAD_NOTE);
  });

  test("a provider error is thrown, so the capture job retries it", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(() => expensesId, () => new Error("503 Service Unavailable"));
    await assert.rejects(capture(NASI), /503/);
  });

  test("a field with no context: ensureFieldContexts is called for that table and EXTRACT reads the contexts it returns", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    // A field from before the context was mandatory, as the cached schema holds it.
    const { collections } = await lib.apps.listCollectionsCached(tenantId);
    const expenses = collections.find((c) => c.id === expensesId)!;
    const item = expenses.fields.find((f) => f.key === "item")!;
    item.description = "";
    const asked: string[] = [];
    stub(
      () => expensesId,
      () => [{ item: "nasi lemak", amount: 3 }],
      async (tenant, collectionId) => {
        asked.push(`${tenant === tenantId}:${collectionId}`);
        return expenses.fields.map((f) => (f.key === "item" ? { ...f, description: "What was bought" } : f));
      },
    );
    try {
      const { capture: cap } = await capture(NASI);
      assert.deepEqual(asked, [`true:${expensesId}`]);
      assert.deepEqual(calls[0].fields.find((f) => f.key === "item"), { key: "item", description: "What was bought" });
      assert.equal(cap.status, "saved");
    } finally {
      lib.cache.invalidateTenantSchema(tenantId);
    }
  });

  test("confirming a held capture without entries runs EXTRACT for the table chosen", async () => {
    const [held] = await lib.withTenant(tenantId, (tx) =>
      tx.insert(lib.t.captures).values({ tenantId, kind: "text", status: "needs_confirmation", transcript: NASI, collectionId: expensesId, entries: [] }).returning({ id: lib.t.captures.id }),
    );
    stub(() => expensesId, () => [{ item: "nasi lemak", amount: 3 }]);
    const res = await lib.pipeline.confirmCapture(tenantId, held.id, [], expensesId);
    assert.ok(res.ok);
    assert.equal(calls[0].transcript, NASI);
    assert.deepEqual(res.entries.map((r) => [r.item, r.amount]), [["nasi lemak", 3]]);
  });
});
