/**
 * The money store on Postgres (src/lib/money/store.ts, drizzle/0016_money_store.sql), over the engine app fixture: its
 * facts read whole and match MoneyResponse, a command sent again writes nothing, two commands at once run one after the
 * other, another tenant reaches none of it, a read sees one snapshot, and a one-off beside a Salary row can be deleted
 * and said again, or moved off its row's date so a moved start leaves it behind. The numbers route's body check too.
 *
 * Needs a real, migrated Postgres, so it is skipped unless TEST_DATABASE_URL is set (see tenant-isolation.test.ts).
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Value } from "@sinclair/typebox/value";
import { MoneyResponse } from "@storelah/shared/api/contracts";
import { audit } from "@storelah/shared/money/audit";
import { currentPm } from "@storelah/shared/money/calendar";
import { moveBounds, type CommandFacts } from "@storelah/shared/money/commands";
import { addDays } from "@storelah/shared/money/ymd";
import type { EngineApp } from "./fixtures/engine-app";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
// The db client reads DATABASE_URL when it is loaded: point it at the test database first.
if (url) process.env.DATABASE_URL = url;

const TODAY = "2026-11-15";

/** True when Postgres refused the row for its row-level security policy, through drizzle's wrapping. */
function refusedByRls(e: unknown): boolean {
  for (let cur: unknown = e, depth = 0; cur && typeof cur === "object" && depth < 5; cur = (cur as { cause?: unknown }).cause, depth++) {
    if (/row-level security/.test(String((cur as { message?: unknown }).message))) return true;
  }
  return false;
}

async function load() {
  const [client, t, drizzle, store, fixture, change, trash, checks] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("drizzle-orm"),
    import("@/lib/money/store"),
    import("./fixtures/engine-app"),
    import("@/lib/record-change"),
    import("@/lib/record-trash"),
    import("@/lib/route-checks"),
  ]);
  return { ...client, t, ...drizzle, ...store, ...fixture, ...change, ...trash, ...checks };
}
type Lib = Awaited<ReturnType<typeof load>>;

describe("the money store", { skip }, () => {
  let lib: Lib;
  let tenantId: string;
  let otherTenant: string;

  before(async () => {
    lib = await load();
    const made = await lib.db.insert(lib.t.tenants).values([{ name: "money store test" }, { name: "money store other" }]).returning({ id: lib.t.tenants.id });
    [tenantId, otherTenant] = made.map((r) => r.id);
  });

  after(async () => {
    await lib.db.delete(lib.t.tenants).where(lib.inArray(lib.t.tenants.id, [tenantId, otherTenant]));
    await lib.pool.end();
  });

  const fresh = () => lib.makeEngineApp(tenantId, TODAY);
  const facts = async (app: EngineApp) => (await lib.loadMoney(tenantId, app.slug, TODAY))!;
  /** What a command said, without the rows it touched, which data-rows.test.ts reads. */
  const said = (outcome: Awaited<ReturnType<Lib["runCommand"]>>) => {
    if (!outcome?.ok) return outcome;
    const { rows, ...rest } = outcome;
    void rows;
    return rest;
  };
  const run = (app: EngineApp, command: Parameters<Lib["runCommand"]>[2]) => lib.runCommand(tenantId, app.slug, command, "person", TODAY).then(said);
  const besides = (f: CommandFacts) => f.postings.filter((p) => p.kind === "beside");
  const rowOf = (f: CommandFacts, id: string) => f.moneyIn.find((r) => r.id === id);

  test("the fixture's facts read whole, pass the audit and match MoneyResponse", async () => {
    const app = await fresh();
    const f = await facts(app);
    assert.deepEqual(audit(f), []);
    assert.equal(f.today, TODAY);
    assert.deepEqual(f.sources.map((s) => [s.name, s.day, s.startsPayMonth, s.nextNatural]), [["Salary", 25, true, "2026-11-25"]]);
    assert.deepEqual(
      f.moneyIn.map((r) => [r.what, r.amount, r.date]).sort(),
      [
        ["Salary", 330_000, "2026-09-25"],
        ["Salary", 330_000, "2026-10-25"],
      ],
    );
    assert.deepEqual(f.commitments.map((c) => [c.what, c.amount, c.day, c.from, c.until]), [["Rent", 75_000, 1, "2026-09-25", null]]);
    assert.deepEqual(f.plan.map((p) => [p.from, p.keep]), [["2026-09-25", 20]]);
    assert.deepEqual(f.spending, [{ date: "2026-10-25", amount: 1400 }]);
    assert.ok(Value.Check(MoneyResponse, JSON.parse(JSON.stringify({ facts: f }))), "the money route's body matches MoneyResponse");
  });

  test("rows read in entry order, however Postgres holds them", async () => {
    const app = await fresh();
    const from = (await facts(app)).sources[0].nextNatural!;
    const added = await run(app, { kind: "changeCommitments", from, rows: [{ what: "Phone", amount: 5_050, day: 20 }, { what: "Gym", amount: 18_050, day: 15 }], removed: [], ends: [] });
    assert.ok(added?.ok, added && !added.ok ? added.refusal : "no app");
    // Last in the table and first by number: only a read sorted by entry number puts it first. Without one, Postgres
    // gives back a row it has just updated last, which moved Phone to the bottom of My commitments on a new end date.
    const gym = (await facts(app)).commitments.find((c) => c.what === "Gym")!;
    await lib.withTenant(tenantId, async (tx) => {
      await tx.execute(lib.sql`select set_config('app.write_actor', 'app', true)`);
      await tx.update(lib.t.records).set({ seq: 0 }).where(lib.eq(lib.t.records.id, gym.id));
    });
    assert.equal((await facts(app)).commitments[0].what, "Gym");
  });

  test("a command sent again writes nothing", async () => {
    const app = await fresh();
    const raise = { kind: "newAmount" as const, sourceId: app.salaryId, from: "2026-11-25", amount: 350_000 };
    assert.deepEqual(await run(app, raise), { ok: true, changed: true });
    assert.deepEqual(await run(app, raise), { ok: true, changed: false });
    const [salary] = (await facts(app)).sources;
    assert.deepEqual(salary.steps, [
      { from: "2026-09-25", amount: 330_000 },
      { from: "2026-11-25", amount: 350_000 },
    ]);

    const got = { kind: "differentAmount" as const, rowId: app.salaryRows[1].id, got: 310_000, what: "Unpaid leave" };
    assert.deepEqual(await run(app, got), { ok: true, changed: true });
    assert.deepEqual(await run(app, got), { ok: true, changed: false });
    const f = await facts(app);
    assert.deepEqual(besides(f).map((p) => [rowOf(f, p.recordId)?.amount, p.of]), [[-20_000, app.salaryRows[1].id]]);
    assert.deepEqual(audit(f), []);
  });

  test("a refusal is in her words and writes nothing", async () => {
    const app = await fresh();
    const outcome = await run(app, { kind: "newAmount", sourceId: app.salaryId, from: "2026-11-20", amount: 350_000 });
    assert.deepEqual(outcome, { ok: false, refusal: "Pick a payday. The next one is 25 Nov." });
    assert.equal((await facts(app)).sources[0].steps.length, 1);
  });

  test("two commands at once run one after the other", async () => {
    const app = await fresh();
    const got = { kind: "differentAmount" as const, rowId: app.salaryRows[0].id, got: 310_000, what: "Unpaid leave" };
    const same = await Promise.all([run(app, got), run(app, got), run(app, got)]);
    assert.deepEqual(same.map((o) => o?.ok && o.changed).sort(), [false, false, true]);
    assert.equal(besides(await facts(app)).length, 1, "one −200, however many saves raced");

    const [raise, keep] = await Promise.all([
      run(app, { kind: "newAmount", sourceId: app.salaryId, from: "2026-11-25", amount: 350_000 }),
      run(app, { kind: "changeSave", from: "2026-11-25", save: 30_000 }),
    ]);
    assert.deepEqual([raise, keep], [{ ok: true, changed: true }, { ok: true, changed: true }]);
    const f = await facts(app);
    assert.equal(f.sources[0].steps.length, 2);
    // The first row from before revision 10 holds its share; the new one, an amount.
    assert.deepEqual(f.plan.map((p) => [p.from, p.save ?? null, p.keep ?? null]).sort(), [["2026-09-25", null, 20], ["2026-11-25", 30_000, null]]);
    assert.deepEqual(audit(f), []);
  });

  test("another tenant reaches none of it", async () => {
    const app = await fresh();
    await run(app, { kind: "newAmount", sourceId: app.salaryId, from: "2026-10-25", amount: 350_000 });
    assert.equal(await lib.loadMoney(otherTenant, app.slug, TODAY), null);
    assert.equal(await lib.runCommand(otherTenant, app.slug, { kind: "changeSave", from: "2026-11-25", save: 30_000 }, "person", TODAY), null);
    const seen = await lib.withTenant(otherTenant, async (tx) => ({
      sources: (await tx.select().from(lib.t.repeatSources)).length,
      postings: (await tx.select().from(lib.t.repeatPostings)).length,
      notices: (await tx.select().from(lib.t.notices)).length,
    }));
    assert.deepEqual(seen, { sources: 0, postings: 0, notices: 0 });
    const mine = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.notices).where(lib.eq(lib.t.notices.appId, app.appId)));
    assert.deepEqual(mine.map((n) => [n.kind, n.actor]), [["top_up_added", "person"]], "the late raise's top-up posted its line");
    // Its own rows can't hang under the first tenant's app or source.
    await assert.rejects(
      lib.withTenant(otherTenant, (tx) => tx.insert(lib.t.repeatPostings).values({ recordId: randomUUID(), tenantId: otherTenant, appId: app.appId, sourceId: app.salaryId, natural: "2026-12-25", kind: "repeat" })),
      refusedByRls,
    );
    await assert.rejects(
      lib.withTenant(otherTenant, (tx) => tx.insert(lib.t.notices).values({ tenantId: otherTenant, appId: app.appId, kind: "row_added", actor: "app" })),
      refusedByRls,
    );
  });

  test("a read sees one snapshot, whatever commits halfway through it", async () => {
    const app = await fresh();
    const before = await lib.withTenant(
      tenantId,
      async (tx) => {
        const target = (await lib.findMoneyApp(tx, tenantId, app.slug))!;
        const first = await lib.readFacts(tx, target, TODAY);
        // The scheduled job, say, adds a row and moves the cursor in its own transaction.
        await lib.runCommand(tenantId, app.slug, { kind: "differentAmount", rowId: app.salaryRows[1].id, got: 350_000, what: "Overtime" }, "person", TODAY);
        await lib.withTenant(tenantId, (other) => other.insert(lib.t.records).values({ tenantId, collectionId: app.tables.spending, data: { item: "Teh", amount: 3, date: TODAY }, source: "form" }));
        const second = await lib.readFacts(tx, target, TODAY);
        const [level] = (await tx.execute<{ transaction_isolation: string }>(lib.sql`show transaction_isolation`)).rows;
        return { first, second, level: level.transaction_isolation };
      },
      { isolation: "repeatable read" },
    );
    assert.equal(before.level, "repeatable read");
    assert.deepEqual(before.second, before.first);
    const now = await facts(app);
    assert.equal(now.moneyIn.length, before.first.moneyIn.length + 1);
    assert.equal(now.spending.length, before.first.spending.length + 1);
  });

  test("a deleted one-off can be said again, and the purge takes its posting", async () => {
    const app = await fresh();
    const got = { kind: "differentAmount" as const, rowId: app.salaryRows[1].id, got: 310_000, what: "Unpaid leave" };
    await run(app, got);
    const [oneOff] = besides(await facts(app));
    const gone = await lib.trashRecords(tenantId, app.tables.moneyIn, [oneOff.recordId], "person");
    assert.ok(gone && "batchId" in gone);
    let f = await facts(app);
    assert.equal(rowOf(f, oneOff.recordId), undefined);
    assert.equal(besides(f).length, 1, "its posting waits in the trash with it");

    assert.deepEqual(await run(app, got), { ok: true, changed: true }, "she got 3,100 again: a new −200");
    f = await facts(app);
    const live = besides(f).filter((p) => rowOf(f, p.recordId));
    assert.deepEqual(live.map((p) => rowOf(f, p.recordId)?.amount), [-20_000]);
    assert.notEqual(live[0].recordId, oneOff.recordId);
    assert.deepEqual(audit(f), []);

    // A day later the next delete purges the trash, and the first one-off's posting goes with it.
    await lib.db.update(lib.t.deletedRecords).set({ deletedAt: lib.sql`now() - interval '25 hours'` }).where(lib.eq(lib.t.deletedRecords.id, oneOff.recordId));
    await lib.trashRecords(tenantId, app.tables.spending, [randomUUID()], "person");
    f = await facts(app);
    assert.deepEqual(besides(f).map((p) => p.recordId), [live[0].recordId]);
  });

  test("a one-off on its row's date moves with the start; a date edit unties it, and the move leaves it behind", async () => {
    const pmOf = (f: CommandFacts) => currentPm(f.state, f.today);
    const moveTo = (f: CommandFacts, avoid: string) => {
      const { first, last } = moveBounds(f, pmOf(f));
      return [addDays("2026-10-25", 3), first, last].find((d) => d >= first && d <= last && d !== "2026-10-25" && d !== avoid)!;
    };

    // Left on its row's date, it goes with the start and keeps its tie.
    const kept = await fresh();
    await run(kept, { kind: "differentAmount", rowId: kept.salaryRows[1].id, got: 310_000, what: "Unpaid leave" });
    let f = await facts(kept);
    const [stays] = besides(f);
    const to = moveTo(f, "");
    assert.deepEqual(await run(kept, { kind: "moveStart", pm: pmOf(f), date: to }), { ok: true, changed: true });
    f = await facts(kept);
    assert.equal(rowOf(f, kept.salaryRows[1].id)?.date, to);
    assert.equal(rowOf(f, stays.recordId)?.date, to);
    assert.equal(besides(f).length, 1);
    assert.deepEqual(audit(f), []);

    // Given its own date, it's hers alone: the posting goes in the same change, and the move leaves it there.
    const app = await fresh();
    await run(app, { kind: "differentAmount", rowId: app.salaryRows[1].id, got: 310_000, what: "Unpaid leave" });
    const [oneOff] = besides(await facts(app));
    const own = "2026-10-26";
    const changed = await lib.changeRecord(tenantId, oneOff.recordId, { date: own }, "person");
    assert.deepEqual(changed && changed.ok, true);
    f = await facts(app);
    assert.equal(besides(f).length, 0);
    assert.equal(rowOf(f, oneOff.recordId)?.amount, -20_000, "the negative stays");
    const moved = moveTo(f, own);
    assert.deepEqual(await run(app, { kind: "moveStart", pm: pmOf(f), date: moved }), { ok: true, changed: true });
    f = await facts(app);
    assert.equal(rowOf(f, app.salaryRows[1].id)?.date, moved);
    assert.equal(rowOf(f, oneOff.recordId)?.date, own);
    assert.deepEqual(audit(f), []);

    // An edit that keeps the date keeps the tie.
    const third = await fresh();
    await run(third, { kind: "differentAmount", rowId: third.salaryRows[1].id, got: 310_000, what: "Unpaid leave" });
    const [tied] = besides(await facts(third));
    await lib.changeRecord(tenantId, tied.recordId, { source: "Unpaid leave, 2 days" }, "person");
    assert.equal(besides(await facts(third)).length, 1);
  });

  test("an app with no money engine has no facts and takes no command", async () => {
    const slug = `plain-${randomUUID().slice(0, 8)}`;
    await lib.withTenant(tenantId, (tx) => tx.insert(lib.t.apps).values({ tenantId, slug, name: "Plain", prompt: "plain", config: { layout: {} } }));
    assert.equal(await lib.loadMoney(tenantId, slug, TODAY), null);
    assert.equal(await lib.runCommand(tenantId, slug, { kind: "changeSave", from: "2026-11-25", save: 30_000 }, "person", TODAY), null);
  });
});

describe("the numbers route's body", () => {
  test("takes one known command, closed, and refuses anything else", async () => {
    const { numbersCommand } = await import("@/lib/route-checks");
    const id = randomUUID();
    assert.deepEqual(numbersCommand({ command: { kind: "changeSave", from: "2026-11-25", save: 30_000 } }), { kind: "changeSave", from: "2026-11-25", save: 30_000 });
    assert.deepEqual(numbersCommand({ command: { kind: "deleteRow", table: "plan", id } }), { kind: "deleteRow", table: "plan", id });
    assert.deepEqual(numbersCommand({ command: { kind: "newDay", sourceId: id, day: "last" } }), { kind: "newDay", sourceId: id, day: "last" });
    for (const bad of [
      null,
      {},
      { command: { kind: "dropTable" } },
      { command: { kind: "changeSave", from: "2026-11-25", save: 30_000, extra: 1 } },
      // Revision 10: the Plan takes an amount, never a share.
      { command: { kind: "changeKeep", from: "2026-11-25", keep: 30 } },
      { command: { kind: "newAmount", sourceId: id, from: "25 Nov", amount: 350_000 } },
      { command: { kind: "newAmount", sourceId: id, from: "2026-11-25", amount: 3500.5 } },
      { command: { kind: "newDay", sourceId: id, day: 32 } },
      { command: { kind: "deleteRow", table: "expenses", id } },
      { command: { kind: "differentAmount", rowId: "not-an-id", got: 1, what: "x" } },
    ]) {
      assert.equal(numbersCommand(bad), null, JSON.stringify(bad));
    }
  });
});
