/**
 * EXTRACT reads every capture (src/lib/ingest/read-entry.ts, src/lib/ai/pipeline.ts): the transcript reaches it as it
 * was heard or typed, with each field's context in the prompt and in the schema; no row is ever built by a rule; the
 * reading started on the pre-decision guess is used when DECIDE chose that table and discarded otherwise; the number
 * re-check asks the same EXTRACT call again; a model failure (an answer unusable after its repair turn) holds the entry
 * in its table with every field empty, or asks which table when "none of these" won, while a valid answer with nothing
 * in it is decided by the nothing-to-save rules, never held as unread; a failed speculative reading of the winner is
 * read once more; EXTRACT always starts beside DECIDE (on the best-filled table when nothing else points to one); a
 * vocabulary echo of the select labels is cut; a field with no context gets one (ensureFieldContexts) only when one is
 * blank, waited for at most FIELD_CONTEXT_WAIT_MS. Also GET /api/captures' Unsaved count (captures-page.ts).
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

const { extractRequest, FIELD_CONTEXT_WAIT_MS, hasBlankContext, readEntry, readOnWinner, speculate, unreadHold, withContexts } = await import("@/lib/ingest/read-entry");
const { InvalidModelOutputError } = await import("@/lib/ai/model-output");
const { NUMBER_CHECK_NOTE } = await import("@/lib/ingest/verify");
const { ONLY_PLACE_ERROR, UNFILLED_PREFIX, UNREAD_NOTE } = await import("@storelah/shared/capture/held-reason");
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
    // Round 93: a text field's line says its numbers are digits, beside the value the model writes.
    assert.equal(item.description, "Item. What was bought. Every number in it in digits, digit words said one by one written together as one number.");
    assert.match(req.system, /The description is the field's meaning/);
    // A general rule for the speaker's own verb before a name, not a list of the verbs a bug happened to show.
    assert.match(req.system, /any verb in any language, tense or form, with the preposition that ties it to the thing/);
    assert.doesNotMatch(req.system, /spend on|spent on|paid for/);
  });

  test("a to-do's priority is picked from what was said: its context and its three values reach EXTRACT for both lists", async () => {
    const { TO_DO_SPEC } = await import("@storelah/shared/templates/todo");
    for (const list of TO_DO_SPEC.collections) {
      const table = { id: `c-${list.key}`, label: list.label, description: list.description, fields: list.fields.map((f) => field(f.key, f.label, f.type, f.description, f.options)) };
      const req = extractRequest("Urgent: send the invoice to Kedai Ali today", table, "2026-11-15T09:41:00+08:00", { currency: "MYR", locale: "en-MY" });
      // In the prompt: what it is, when it's High, Low or Normal, and the values it may take.
      assert.match(req.prompt, /- priority \(select\): Priority\. How much it matters, from how it was said: High when said to be urgent, important, a priority or ASAP/, list.key);
      assert.match(req.prompt, /Low when said to be no rush or low priority; else Normal\. Allowed values: low, normal, high/, list.key);
      // In its schema property: one of the three, or none (which the apps show as Normal, the drawer's default).
      const priority = (req.schema as { properties: { entries: { items: { properties: Record<string, { enum?: unknown[]; description: string }> } } } }).properties.entries.items.properties.priority;
      assert.deepEqual(priority.enum, ["low", "normal", "high", null], list.key);
      assert.match(priority.description, /^Priority\. How much it matters/);
      // Work's type is gone: nothing asks the model for one.
      assert.doesNotMatch(req.prompt, /- type \(select\)/);
    }
  });

  test("round 93: every text field's numbers are digits, a to-do's time is a clock field, and a time is only one said", async () => {
    const { TO_DO_SPEC } = await import("@storelah/shared/templates/todo");
    for (const list of TO_DO_SPEC.collections) {
      const table = { id: `c-${list.key}`, label: list.label, description: list.description, fields: list.fields.map((f) => field(f.key, f.label, f.type, f.description, f.options)) };
      const req = extractRequest("Tomorrow, send the car for repair. Six eight six six eight.", table, "2026-12-05T10:53:00+08:00", { currency: "MYR", locale: "en-MY" });
      const props = (req.schema as { properties: { entries: { items: { properties: Record<string, { description: string; pattern?: string }> } } } }).properties.entries.items.properties;
      const digits = /\. Every number in it in digits, digit words said one by one written together as one number\.$/;
      assert.match(props.what.description, /^What\. The to-do, in a few words, /, list.key);
      assert.match(props.what.description, digits, list.key);
      // Round 97: a note's line goes on to say it may be laid out with the note's marks, its words kept.
      assert.match(props.notes.description, /\. Every number in it in digits, digit words said one by one written together as one number\. A note: the person's words, laid out with the note marks when they list or stress things, never a word added, dropped or moved\.$/, list.key);
      // The time: its hours and minutes, never "digits"; the model is not held to a pattern (an answer that missed it
      // would fail the whole reading), the save is (lenient drops a time that can't be on a clock).
      assert.equal(list.fields.find((f) => f.key === "time")?.options.clock, true, list.key);
      assert.match(props.time.description, /The hour 00 to 23 and the minutes 00 to 59\.$/, list.key);
      assert.equal(props.time.pattern, undefined, list.key);
      assert.doesNotMatch(props.date.description, /digits/, list.key);
    }
    const { system } = extractRequest(NASI, EXPENSES, "2026-10-21T12:00:00+08:00", { currency: "MYR", locale: "en-MY" });
    assert.match(system, /A time field holds a time of day only when the entry says one .* as 24-hour HH:MM with the hour 00 to 23 and the minutes 00 to 59\./);
    assert.match(system, /A time is an hour with at most its minutes after it; more digit words than that, said one by one, are a code or a number and never a time, even after "at"\. A time that cannot be on a clock is null/);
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

  test("a writer slower than the wait, or failing: the blank context reads as its label and the capture goes on", async () => {
    const blank = { ...EXPENSES, fields: [field("item", "Item", "text", ""), ...EXPENSES.fields.slice(1)] };
    const started = Date.now();
    const slow = await withContexts(blank, () => new Promise(() => {}), 30);
    assert.ok(Date.now() - started < 1000);
    assert.equal((slow.fields[0] as { description: string }).description, "Item");
    assert.equal((slow.fields[1] as { description: string }).description, "How much it cost", "a field with a context keeps it");
    const warn = console.warn;
    console.warn = () => {};
    try {
      const failed = await withContexts(blank, async () => Promise.reject(new Error("db down")), 30);
      assert.equal((failed.fields[0] as { description: string }).description, "Item");
    } finally {
      console.warn = warn;
    }
    assert.ok(FIELD_CONTEXT_WAIT_MS > 0 && FIELD_CONTEXT_WAIT_MS <= 2000, "a short wait on the capture path");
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
    const spec = speculate<{ id: string }>(OTHER, async () => {
      throw new Error("boom");
    });
    await new Promise((ok) => setTimeout(ok, 0));
    const got = await readOnWinner<{ id: string }>(EXPENSES, spec, async () => read([{ item: "x" }]));
    assert.deepEqual([got.path, got.discarded, got.retried], ["llm", true, false]);
  });

  for (const failure of [new Error("503 Service Unavailable"), new InvalidModelOutputError("bad")]) {
    test(`the speculative reading of the winner failed (${failure.name}): the winner is read once more`, async () => {
      const tables: string[] = [];
      let n = 0;
      const run = async (c: { id: string }) => {
        tables.push(c.id);
        if (++n === 1) throw failure;
        return read([{ item: "nasi lemak" }]);
      };
      const got = await readOnWinner(EXPENSES, speculate(EXPENSES, run), run);
      assert.deepEqual(tables, ["c-expenses", "c-expenses"]);
      assert.deepEqual([got.path, got.discarded, got.retried], ["llm", false, true]);
      assert.deepEqual((got.first as { entries: Row[] }).entries, [{ item: "nasi lemak" }]);
    });
  }

  test("the second reading failing too is what the capture's rules see (thrown or held by readEntry)", async () => {
    const run = async () => Promise.reject(new InvalidModelOutputError("bad"));
    const got = await readOnWinner(EXPENSES, speculate(EXPENSES, run), run);
    assert.ok(got.first instanceof InvalidModelOutputError);
    assert.equal(got.retried, true);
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
        {
          tenantId,
          collectionId: notes.id,
          key: "category",
          label: "Category",
          description: "Kind of spending",
          type: "select",
          options: { choices: ["Food", "Transport", "Shopping", "Fun", "Health"].map((label) => ({ value: label.toLowerCase(), label })) },
          position: 1,
        },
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

  /**
   * Stands in for DECIDE (Jev sure of `winner`, or the distribution `route` gives: table id or "none" -> probability)
   * and EXTRACT (`answer` per call), recording what EXTRACT was sent.
   */
  function stub(winner: () => string, answer: (call: Call, n: number) => Row[] | Error, contexts?: Models["fieldContexts"], route?: Record<string, number>) {
    calls = [];
    const models = lib.pipeline.captureModels;
    models.decide = async (_transcript, apps) => {
      const tables = apps.flatMap((a) => a.tables);
      const key = tables.find((x) => x.col.id === winner())?.key ?? "none_of_these";
      const probabilities = route
        ? Object.fromEntries([...tables.map((x) => [x.key, route[x.col.id] ?? 0] as const), ["none_of_these", route.none ?? 0]])
        : Object.fromEntries([...tables.map((x) => [x.key, x.key === key ? 0.97 : 0.01] as const), ["none_of_these", 0.01]]);
      const choice = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0][0];
      return { answers: { route: { choice, probabilities, confidence: probabilities[choice] } }, model: "jev-stub", ms: 1 };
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

  test("a valid answer with nothing in it is no model failure: the routed entry is held for its details, never as unread", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(() => expensesId, () => [{ item: null, amount: null }]);
    const { capture: cap } = await capture(NASI);
    assert.equal(cap.status, "needs_confirmation");
    assert.equal(cap.collectionId, expensesId);
    assert.deepEqual(cap.entries, []);
    assert.equal((cap.decision as Record<string, unknown>).unfilled, "nothing_found");
    assert.equal(cap.error, `${UNFILLED_PREFIX} Nothing to save was found in that entry.`);
    assert.notEqual(cap.error, UNREAD_NOTE);
  });

  test("chit-chat (benchmark): \"To-dos\" that EXTRACT finds nothing in is never held as unread; \"For this,\" is not an entry", async () => {
    lib.cache.rememberLastTable(tenantId, notesId);
    stub(() => notesId, () => [{ text: null }]);
    const { capture: todos } = await capture("To-dos");
    assert.notEqual(todos.error, UNREAD_NOTE);
    assert.notEqual((todos.decision as Record<string, unknown>).unfilled, "extract_failed");
    const { capture: forThis } = await capture("For this,");
    assert.equal(forThis.status, "failed");
    assert.equal(forThis.error, "This did not match any of your apps.");
  });

  test("only the app's or table's name (\"Money\", \"Expenses.\"), however sure the table: failed as nothing to record", async () => {
    for (const text of ["Money", "Expenses.", "the money app"]) {
      lib.cache.rememberLastTable(tenantId, expensesId);
      stub(() => expensesId, () => [{ item: null, amount: null }]);
      const { capture: cap } = await capture(text);
      assert.equal(cap.status, "failed", text);
      assert.equal(cap.error, ONLY_PLACE_ERROR, text);
      assert.equal((cap.decision as Record<string, unknown>).onlyPlace, true, text);
      assert.deepEqual(cap.entries, [], text);
    }
    // With a value it is an entry: "Money 12 ringgit" is not this rule (saved or held by the usual ones).
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(() => expensesId, () => [{ item: null, amount: 12 }]);
    const { capture: withValue } = await capture("Money 12 ringgit");
    assert.notEqual((withValue.decision as Record<string, unknown>).onlyPlace, true);
  });

  test("benchmark 1191c074: three dishes \"each of them is ten ringgit\", the table sure: saved, never held as naming nothing", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    const rows = [{ item: "Dak Silama", amount: 10 }, { item: "fried rice", amount: 10 }, { item: "chicken curry mee", amount: 10 }];
    stub(() => expensesId, () => rows);
    const { capture: cap } = await capture("Dak Silama, fried rice, and chicken curry mee, each of them is ten ringgit.");
    assert.equal(cap.status, "saved", cap.error ?? "");
    assert.deepEqual(cap.entries, rows);
    assert.equal((cap.decision as Record<string, unknown>).rescued, undefined);
  });

  test("held unsure (a table won under the gate) with an unusable EXTRACT answer: held there unread, the place still offered", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(() => expensesId, () => new InvalidModelOutputError("Model output failed validation after 2 attempts"), undefined, { [expensesId]: 0.4, [notesId]: 0.35, none: 0.25 });
    const { capture: cap } = await capture(NASI);
    const d = cap.decision as Record<string, unknown>;
    assert.equal(cap.status, "needs_confirmation");
    assert.ok(d.target, "a table won");
    assert.equal(cap.collectionId, expensesId);
    assert.deepEqual(cap.entries, []);
    assert.equal(d.unfilled, "extract_failed");
    assert.equal(cap.error, UNREAD_NOTE);
    assert.ok(Array.isArray(d.suggestions) && (d.suggestions as unknown[]).length > 0);
  });

  test("held unsure with a valid answer that holds nothing: the usual hold and its reason, not unread", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(() => expensesId, () => [{ item: null, amount: null }], undefined, { [expensesId]: 0.4, [notesId]: 0.35, none: 0.25 });
    const { capture: cap } = await capture(NASI);
    const d = cap.decision as Record<string, unknown>;
    assert.equal(cap.status, "needs_confirmation");
    assert.equal(d.unfilled, undefined);
    assert.match(cap.error ?? "", /^Not sure where this goes: Expenses looks closest/);
    assert.deepEqual(cap.entries, []);
  });

  test("\"none of these\" won and EXTRACT failed: the hold still asks which table, never a details hold on the top one", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(() => "none", () => new InvalidModelOutputError("bad"), undefined, { [expensesId]: 0.35, [notesId]: 0.05, none: 0.6 });
    const { capture: cap } = await capture("nasi lemak at the corner stall");
    const d = cap.decision as Record<string, unknown>;
    assert.equal(cap.status, "needs_confirmation");
    assert.equal(d.target, null, "none of these won");
    assert.equal(d.unfilled, undefined);
    assert.match(cap.error ?? "", /^Not sure where this goes/);
    assert.deepEqual(cap.entries, []);
    assert.deepEqual(cap.extraction, { unread: true });
    assert.ok(Array.isArray(d.suggestions) && (d.suggestions as unknown[]).length > 0);
  });

  test("\"none of these\" won and EXTRACT validly found nothing: failed, nothing to save", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(() => "none", () => [{ item: null, amount: null }], undefined, { [expensesId]: 0.35, [notesId]: 0.05, none: 0.6 });
    const { capture: cap } = await capture("nasi lemak at the corner stall");
    assert.equal(cap.status, "failed");
    assert.ok((cap.decision as Record<string, unknown>).nothingToSave);
  });

  for (const failure of [() => new Error("503 Service Unavailable"), () => new InvalidModelOutputError("bad")]) {
    test(`the speculative reading of the winner failed (${failure().name}): one fresh reading of the winner is saved`, async () => {
      lib.cache.rememberLastTable(tenantId, expensesId);
      stub(() => expensesId, (_c, n) => (n === 1 ? failure() : [{ item: "nasi lemak", amount: 3 }]));
      const { capture: cap } = await capture(NASI);
      assert.deepEqual(calls.map((c) => c.table), ["Expenses", "Expenses"]);
      assert.equal(cap.status, "saved");
      assert.deepEqual(cap.entries, [{ item: "nasi lemak", amount: 3 }]);
      assert.equal(cap.timings.extractRetried, 1);
      assert.equal((cap.decision as Record<string, unknown>).extractPath, "llm");
    });
  }

  test("no last table and no similar entry: EXTRACT still starts beside DECIDE, on the table whose fields take the entry", async () => {
    (globalThis as unknown as Record<symbol, Map<string, string> | undefined>)[Symbol.for("storelah.ingest.lastTable")]?.delete(tenantId);
    stub(() => notesId, (call) => (call.table === "Notes" ? [{ text: NASI }] : [{ item: "nasi lemak", amount: 3 }]));
    const { capture: cap } = await capture(NASI);
    assert.deepEqual(calls.map((c) => c.table), ["Expenses", "Notes"], "speculated on Expenses (it takes the amount), DECIDE chose Notes");
    assert.equal(cap.timings.extractDiscarded, 1);
    assert.equal(cap.collectionId, notesId);
  });

  test("a field-context writer that hangs is waited for at most FIELD_CONTEXT_WAIT_MS: EXTRACT reads the label", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    const { collections } = await lib.apps.listCollectionsCached(tenantId);
    const item = collections.find((c) => c.id === expensesId)!.fields.find((f) => f.key === "item")!;
    item.description = "";
    stub(() => expensesId, () => [{ item: "nasi lemak", amount: 3 }], () => new Promise(() => {}));
    try {
      const started = Date.now();
      const { capture: cap } = await capture(NASI);
      assert.ok(Date.now() - started < FIELD_CONTEXT_WAIT_MS + 2000);
      assert.deepEqual(calls[0].fields.find((f) => f.key === "item"), { key: "item", description: "Item" });
      assert.equal(cap.status, "saved");
    } finally {
      lib.cache.invalidateTenantSchema(tenantId);
    }
  });

  test("a vocabulary echo (clip f328d450): the select labels grok returned as the transcript are cut and the capture fails as unheard", async () => {
    lib.cache.rememberLastTable(tenantId, expensesId);
    stub(() => expensesId, () => assert.fail("nothing was heard: EXTRACT is not asked"));
    const heard = (text: string) => lib.pipeline.runCapture({ tenantId, kind: "voice", heard: text, persist: false });
    const { capture: echo } = await heard("Food, Transport, Shopping, Fun, Health, ringgit");
    assert.equal(echo.status, "failed");
    assert.equal(echo.error, "Nothing was heard.");
    assert.equal(echo.transcript, "");
    // A sentence that names one or two of the labels is what the person said.
    stub(() => expensesId, () => [{ item: "nasi lemak", amount: 10 }]);
    const { capture: said } = await heard("Ten ringgit nasi lemak, food, health stuff");
    assert.equal(said.transcript, "Ten ringgit nasi lemak, food, health stuff");
    assert.equal(calls[0]?.transcript, "Ten ringgit nasi lemak, food, health stuff", "EXTRACT reads it as said");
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

  test("GET /api/captures `unsaved`: only needs_confirmation, only the tenant's own, only on the first page of the whole log", async () => {
    const { capturesPage } = await import("@/lib/captures-page");
    const { db, withTenant, t } = lib;
    const made = await db.insert(t.tenants).values([{ name: "unsaved a" }, { name: "unsaved b" }]).returning({ id: t.tenants.id });
    const [a, b] = made.map((r) => r.id);
    try {
      type Status = (typeof t.captures.$inferInsert)["status"];
      const rows = (tenant: string, statuses: Status[]) => statuses.map((status) => ({ tenantId: tenant, kind: "text", status, transcript: `${status} entry` }));
      await withTenant(a, (tx) => tx.insert(t.captures).values(rows(a, ["needs_confirmation", "needs_confirmation", "saved", "confirmed", "failed", "discarded", "processing"])));
      await withTenant(b, (tx) => tx.insert(t.captures).values(rows(b, ["needs_confirmation"])));
      assert.equal(await lib.apps.unsavedCount(a), 2);
      assert.equal(await lib.apps.unsavedCount(b), 1, "another tenant's holds are not counted");
      const first = await capturesPage(a, {});
      assert.equal(first.unsaved, 2);
      assert.equal(first.rows.length, 7);
      const cursor = Buffer.from(JSON.stringify({ at: new Date().toISOString(), id: randomUUID() })).toString("base64url");
      assert.equal("unsaved" in (await capturesPage(a, { cursor })), false, "a later page has no count");
      assert.equal("unsaved" in (await capturesPage(a, { appId: randomUUID() })), false, "one app's log has no count");
      assert.equal((await capturesPage(b, {})).unsaved, 1);
    } finally {
      await db.delete(t.tenants).where(lib.inArray(t.tenants.id, [a, b]));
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
