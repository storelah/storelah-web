/**
 * A capture that would file a Money in row that is one of the app's repeating sources, in a pay month that source comes
 * in, is held to ask first instead of saved (src/lib/money/repeats.ts, src/lib/ai/pipeline.ts): the app adds that money
 * by itself, so "Salary masuk" or "gaji masuk" would count it twice. The name matches by whole words against the person's
 * own source names; a row named like none of them is put to the model, offered the sources that come in its pay month.
 * That answer only holds: confirming saves the row as it was read. Any other money in, a row outside a pay month the
 * source comes in, a failed answer, and a row a person adds by hand are saved as before.
 *
 * The model calls are stood in for (pipeline.ts captureModels): no network. The database part needs a migrated throwaway
 * Postgres (TEST_DATABASE_URL, see tenant-isolation.test.ts) and is skipped without one.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { EngineState } from "@storelah/shared/money/calendar";
import type { RepeatSource } from "@storelah/shared/money/schedule";
import { addDays, nextMonth, onOrBefore, type Ymd } from "@storelah/shared/money/ymd";
import type { EngineApp } from "./fixtures/engine-app";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
process.env.DATABASE_URL = url ?? process.env.DATABASE_URL ?? "postgres://unused@127.0.0.1:1/unused";
process.env.DASHSCOPE_API_KEY ??= "test-key-unused";
process.env.CAPTURE_LOG = "off";

const { localToday } = await import("@storelah/shared/format");
const { heldMissing, heldReason } = await import("@storelah/shared/capture/held-reason");
const { repeatingSourceOf, sourcesNamed } = await import("@/lib/money/repeats");
const { askSameIncome, SAME_INCOME_TIMEOUT_MS } = await import("@/lib/ai/same-income");
const { SAME_INCOME_SYSTEM_PROMPT, sameIncomeUserPrompt } = await import("@/prompts/PROMPTS-INGEST-DATA/SAME-INCOME/same-income");

describe("a name like a repeating source's", () => {
  const sources = [{ name: "Salary" }, { name: "Rental from Ali" }];
  const named = (what: string) => sourcesNamed(sources, what).map((s) => s.name);

  test("matches whatever else is said around it, in any case", () => {
    assert.deepEqual(named("Salary masuk"), ["Salary"]);
    assert.deepEqual(named("salary"), ["Salary"]);
    assert.deepEqual(named("  SALARY, October "), ["Salary"]);
    assert.deepEqual(named("Rental"), ["Rental from Ali"]);
    assert.deepEqual(named("rental from ali masuk"), ["Rental from Ali"]);
  });

  test("doesn't match another name, part of a word, or nothing", () => {
    assert.deepEqual(named("Bonus"), []);
    assert.deepEqual(named("Salaryman refund"), []);
    assert.deepEqual(named(""), []);
    assert.deepEqual(named("masuk"), []);
  });
});

describe("money in named like no source", () => {
  // The pay month under way runs from 25 Oct to 24 Nov 2026. Salary starts pay months; Rental comes on the 5th.
  const today: Ymd = "2026-11-05";
  const state: EngineState = { firstStart: "2026-09-25", setupOn: "2026-09-25", paydays: [{ from: "2026-09-25", day: 25, sourceId: "salary", anchors: [] }], moved: {} };
  const source = (id: string, name: string, day: number, startsPayMonth: boolean, from: Ymd): RepeatSource => ({ id, name, day, startsPayMonth, steps: [{ from, amount: 100_000 }], until: null, nextNatural: null });
  const salary = source("salary", "Salary", 25, true, "2026-09-25");
  const rental = source("rental", "Rental from Ali", 5, false, "2026-09-05");
  const fromDecember = source("later", "Allowance", 5, false, "2026-12-05");

  /** The check with the model stood in for, and what it was asked and which failures it reported. */
  async function check(rows: Record<string, unknown>[], answer: (what: string) => Promise<string | null>, sources = [salary, rental]) {
    const calls: { what: string; names: readonly string[] }[] = [];
    const failures: unknown[] = [];
    const found = await repeatingSourceOf(sources, state, rows, today, async (what, names) => {
      calls.push({ what, names });
      return answer(what);
    }, (e) => failures.push(e));
    return { found, calls, failures };
  }
  const SALARY_HELD = { sourceId: "salary", name: "Salary", payday: true };
  const noCall = async () => assert.fail("the model isn't asked");

  test("a match holds it, whatever the answer's case, and the source is named as the app names it", async () => {
    const said = await check([{ source: "gaji", amount: 3300 }], async () => "Salary");
    assert.deepEqual(said.found, SALARY_HELD);
    assert.deepEqual(said.calls, [{ what: "gaji", names: ["Salary", "Rental from Ali"] }], "the row's name and the month's sources");
    assert.deepEqual((await check([{ source: "gaji" }], async () => "sALARY")).found, SALARY_HELD);
    assert.deepEqual((await check([{ source: "sewa rumah" }], async () => "Rental from Ali")).found, { sourceId: "rental", name: "Rental from Ali", payday: false });
  });

  test("no match holds nothing", async () => {
    const said = await check([{ source: "bonus" }], async () => null);
    assert.equal(said.found, null);
    assert.equal(said.calls.length, 1);
    assert.deepEqual(said.failures, []);
  });

  test("an answer that isn't exactly a name offered is no match", async () => {
    for (const invented of ["Gaji", "Salary (monthly)", "Salary ", "none", ""]) assert.equal((await check([{ source: "gaji" }], async () => invented)).found, null, invented);
    // A real source that doesn't come that month was never offered.
    const said = await check([{ source: "elaun" }], async () => "Allowance", [salary, fromDecember]);
    assert.deepEqual(said.calls[0].names, ["Salary"]);
    assert.equal(said.found, null);
  });

  test("a failure holds nothing and is reported", async () => {
    const refused = new Error("refused");
    const said = await check([{ source: "gaji" }], async () => {
      throw refused;
    });
    assert.equal(said.found, null);
    assert.deepEqual(said.failures, [refused]);
  });

  test("no answer in time holds nothing and is reported", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const asked = check([{ source: "gaji" }], () => new Promise(() => {}));
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(SAME_INCOME_TIMEOUT_MS);
    const said = await asked;
    assert.equal(said.found, null);
    assert.equal((said.failures[0] as Error).name, "TimeoutError");
  });

  test("no call when no source comes that month", async () => {
    assert.equal((await check([{ source: "gaji", date: "2026-09-01" }], noCall)).found, null, "before the first pay month");
    assert.equal((await check([{ source: "gaji" }], noCall, [fromDecember])).found, null, "it starts next pay month");
    assert.equal((await check([{ source: "gaji" }], noCall, [])).found, null, "no sources");
  });

  test("no call for a row the words settle, or one with no name", async () => {
    assert.deepEqual((await check([{ source: "Salary masuk" }], noCall)).found, SALARY_HELD);
    assert.deepEqual((await check([{ source: "bonus" }, { source: "Salary" }], noCall)).found, SALARY_HELD, "the words win across rows");
    assert.equal((await check([{ source: "Salary", date: "2026-09-01" }], noCall)).found, null, "named like a source that didn't come then");
    assert.equal((await check([{ source: "Allowance" }], noCall, [salary, fromDecember])).found, null, "named like a source that comes later");
    assert.equal((await check([{ amount: 3300 }, { source: "" }, { source: " - " }], noCall)).found, null);
  });

  test("each row is asked about with its own pay month's sources; any match holds", async () => {
    const said = await check([{ source: "bonus" }, { source: "gaji" }, { source: "elaun", date: "2026-12-10" }], async (what) => (what === "gaji" ? "Salary" : null), [salary, fromDecember]);
    assert.deepEqual(said.found, SALARY_HELD);
    assert.deepEqual(said.calls.map((c) => [c.what, c.names]), [["bonus", ["Salary"]], ["gaji", ["Salary"]], ["elaun", ["Salary", "Allowance"]]]);
  });

  test("the rows are never touched", async () => {
    const row = Object.freeze({ source: "gaji", amount: 3300 });
    await check([row], async () => "Salary");
    assert.deepEqual(row, { source: "gaji", amount: 3300 });
  });

  test("no AI configured asks nothing and reports nothing", async () => {
    const key = process.env.DASHSCOPE_API_KEY;
    delete process.env.DASHSCOPE_API_KEY;
    try {
      assert.equal(await askSameIncome("gaji", ["Salary"]), null);
    } finally {
      process.env.DASHSCOPE_API_KEY = key;
    }
  });

  test("the prompt carries the row's name and the sources, and no word of its own for either", () => {
    assert.match(sameIncomeUserPrompt("工资", ["Salary"]), /\["Salary"\][^]*"工资"/);
    assert.doesNotMatch(SAME_INCOME_SYSTEM_PROMPT, /\b(?:salary|gaji|wages?|rent|rental|bonus|refund|tutoring)\b/i);
  });
});

async function load() {
  const [client, t, drizzle, pipeline, cache, fixture, create] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/ai/pipeline"),
    import("@/lib/ingest/schema-cache"),
    import("./fixtures/engine-app"),
    import("@/lib/record-create"),
  ]);
  return { ...client, t, ...drizzle, pipeline, cache, ...fixture, ...create };
}
type Lib = Awaited<ReturnType<typeof load>>;

describe("a capture of money the app adds by itself", { skip }, () => {
  let lib: Lib;
  let tenantId: string;
  let app: EngineApp;
  /** What EXTRACT reads, per capture. */
  let reading: Record<string, unknown>[];
  /** Whether the model takes a row named like no source for one that comes that month. */
  let answer: (what: string, names: readonly string[]) => Promise<string | null>;
  const today = localToday();
  // Pay month 0 starts on the 25th before last (the fixture), so a day before it counts in no pay month.
  const beforeFirst = addDays(onOrBefore(addDays(onOrBefore(today, 25), -1), 25), -3);

  const moneyIn = async () => (await lib.db.select().from(lib.t.records).where(lib.eq(lib.t.records.collectionId, app.tables.moneyIn))).map((r) => r.data);
  const fieldsOf = async (collectionId: string) => lib.db.select().from(lib.t.fields).where(lib.eq(lib.t.fields.collectionId, collectionId));
  const capture = (text: string, row: Record<string, unknown>, model: typeof answer = async () => null) => {
    reading = [row];
    answer = model;
    return lib.pipeline.runCapture({ tenantId, kind: "text", text, appId: app.appId });
  };

  before(async () => {
    lib = await load();
    const [tenant] = await lib.db.insert(lib.t.tenants).values({ name: "capture repeats test" }).returning({ id: lib.t.tenants.id });
    tenantId = tenant.id;
    app = await lib.makeEngineApp(tenantId, today);
    // A second repeating source, beside the one that starts the pay month: rent a tenant pays on the 5th.
    const next = nextMonth(onOrBefore(today, 5), 5);
    await lib.withTenant(
      tenantId,
      (tx) =>
        tx.insert(lib.t.repeatSources).values({
          id: randomUUID(),
          tenantId,
          appId: app.appId,
          name: "Rental from Ali",
          nameKey: "rental from ali",
          day: "5",
          startsPayMonth: false,
          steps: [{ from: onOrBefore(today, 5), amount: 90_000 }],
          nextNatural: next,
          nextDue: next,
        }),
      { actor: "app" },
    );
    lib.cache.invalidateTenantSchema(tenantId);
    const models = lib.pipeline.captureModels;
    models.decide = async (_transcript, apps) => {
      const tables = apps.flatMap((a) => a.tables);
      const winner = tables.find((x) => x.col.id === app.tables.moneyIn);
      const probabilities = Object.fromEntries([...tables.map((x) => [x.key, x === winner ? 0.97 : 0.01] as const), ["none_of_these", 0.01]]);
      return { answers: { route: { choice: winner?.key ?? "none_of_these", probabilities, confidence: 0.97 } }, model: "stub", ms: 1 };
    };
    models.extract = async () => ({ entries: reading, ms: 1, attempts: 1 });
    models.fieldContexts = async () => assert.fail("every field has a context");
    models.sameIncome = (what, names) => answer(what, names);
  });

  after(async () => {
    if (!lib) return;
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  test("Salary masuk is held to ask, says why, and confirming saves it as read", async () => {
    const before = (await moneyIn()).length;
    const { capture: held } = await capture("Salary masuk 3300", { source: "Salary masuk", amount: 3300, date: today });
    assert.equal(held.status, "needs_confirmation");
    assert.equal(held.collectionId, app.tables.moneyIn);
    assert.deepEqual(held.entries, [{ source: "Salary masuk", amount: 3300, date: today }], "kept as the model read it");
    assert.equal((await moneyIn()).length, before, "nothing saved yet");

    const fields = await fieldsOf(app.tables.moneyIn);
    const ask = heldMissing(held, fields);
    assert.deepEqual(ask, { keys: [], question: "Your salary is added by itself on payday. Add this one too?" });
    assert.equal(heldReason(held).kind, "missing", "it names its app in Notifications");

    const saved = await lib.pipeline.confirmCapture(tenantId, held.id, held.entries ?? []);
    assert.equal(saved.ok, true);
    const rows = await moneyIn();
    assert.equal(rows.length, before + 1);
    assert.ok(rows.some((r) => r.source === "Salary masuk" && r.amount === 3300 && r.date === today), "the number as read");
  });

  test("gaji, read as Salary, is held with no model call, and so is any repeating source", async () => {
    const gaji = await capture("gaji masuk 3300", { source: "Salary", amount: 3300, date: today });
    assert.equal(gaji.capture.status, "needs_confirmation");

    const rent = await capture("Rental from Ali 900", { source: "Rental", amount: 900, date: today });
    assert.equal(rent.capture.status, "needs_confirmation");
    assert.equal(heldMissing(rent.capture, await fieldsOf(app.tables.moneyIn))?.question, "Your rental from Ali is added by itself each month. Add this one too?");
  });

  test("gaji, read as gaji, is held when the model says it is the salary, and confirming saves it as read", async () => {
    const before = (await moneyIn()).length;
    const offered: (readonly string[])[] = [];
    const row = { source: "gaji", amount: 3300, date: today };
    const { capture: held } = await capture("gaji masuk 3300", row, async (_what, names) => {
      offered.push(names);
      return "Salary";
    });
    assert.equal(held.status, "needs_confirmation");
    assert.deepEqual(offered, [["Salary", "Rental from Ali"]]);
    assert.deepEqual(held.entries, [row], "kept as the model read it");
    assert.deepEqual((held.decision as { repeatsAlready?: unknown }).repeatsAlready, { sourceId: app.salaryId, name: "Salary", payday: true });
    assert.equal(heldMissing(held, await fieldsOf(app.tables.moneyIn))?.question, "Your salary is added by itself on payday. Add this one too?");
    assert.equal((await moneyIn()).length, before, "nothing saved yet");

    const saved = await lib.pipeline.confirmCapture(tenantId, held.id, []);
    assert.equal(saved.ok, true);
    const rows = await moneyIn();
    assert.equal(rows.length, before + 1);
    assert.ok(rows.some((r) => r.source === "gaji" && r.amount === 3300 && r.date === today), "the row as read");
  });

  test("a model that fails, or names a source it wasn't offered, saves it as before", async () => {
    const failed = await capture("gaji dah masuk 3300", { source: "gaji", amount: 3300, date: today }, async () => {
      throw new Error("refused");
    });
    assert.equal(failed.capture.status, "saved");
    assert.equal((failed.capture.decision as { repeatsAlready?: unknown }).repeatsAlready, undefined);
    const invented = await capture("pay 3300", { source: "pay", amount: 3300, date: today }, async () => "Pay");
    assert.equal(invented.capture.status, "saved");
  });

  test("the model is asked after the transaction has closed", async () => {
    const { pool } = lib;
    const idle = () => pool.totalCount === pool.idleCount && pool.waitingCount === 0;
    while (!idle()) await new Promise((resolve) => setTimeout(resolve, 10));
    let inUse: number | undefined;
    const { repeatsAlready } = await import("@/lib/money/repeats");
    const found = await repeatsAlready(tenantId, app.tables.moneyIn, [{ source: "gaji" }], today, async () => {
      inUse = pool.totalCount - pool.idleCount;
      return "Salary";
    });
    assert.equal(found?.name, "Salary");
    assert.equal(inUse, 0, "no connection is held during the call");
  });

  test("other money in, and a row in no pay month the source comes in, are saved", async () => {
    const bonus = await capture("Bonus masuk 500", { source: "Bonus", amount: 500, date: today });
    assert.equal(bonus.capture.status, "saved");

    const early = await capture(`Salary 3300 on ${beforeFirst}`, { source: "Salary", amount: 3300, date: beforeFirst });
    assert.equal(early.capture.status, "saved", "before the first pay month, nothing came by itself");
  });

  test("a row a person adds by hand is saved", async () => {
    const typed = await lib.createRecord(tenantId, app.tables.moneyIn, { source: "Salary", amount: 3300, date: today }, "form", "person");
    assert.equal(typed?.ok, true);
  });
});
