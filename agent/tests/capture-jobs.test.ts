/**
 * Background capture jobs (src/lib/ingest/jobs.ts): the keyed queue's concurrency and de-duplication, idempotent
 * accept, claiming, retries up to the maximum, and the resume of captures abandoned by a crash. An in-memory store
 * stands in for Postgres; nothing there touches a database or the network. The Postgres store's own rules (when an entry
 * was made, giving up on a routed capture) run against the test database (TEST_DATABASE_URL) at the end.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createCaptureJobs, createQueue, giveUpReason, type CaptureStore, type JobRow, type NewJob } from "@/lib/ingest/jobs";

/** The same rules as the Postgres store: unique (tenant, clientKey), guarded claim, guarded fail. */
function memoryStore(clock: () => number) {
  const rows = new Map<string, JobRow & { error?: string }>();
  let seq = 0;
  const store: CaptureStore = {
    async findByClientKey(tenantId, clientKey) {
      return [...rows.values()].find((r) => r.tenantId === tenantId && r.clientKey === clientKey) ?? null;
    },
    async insert(job: NewJob) {
      const existing = job.clientKey ? await store.findByClientKey(job.tenantId, job.clientKey) : null;
      if (existing) return { row: existing, created: false };
      const row: JobRow = { ...job, id: `c${++seq}`, status: "processing", attempts: 0, updatedAt: new Date(clock()), createdAt: job.createdAt ?? new Date(clock()) };
      rows.set(row.id, row);
      return { row: { ...row }, created: true };
    },
    async claim(id, expected) {
      const r = rows.get(id);
      if (!r || r.status !== "processing" || r.attempts !== expected) return null;
      r.attempts++;
      r.updatedAt = new Date(clock());
      return { ...r };
    },
    async findStale(before, limit) {
      return [...rows.values()]
        .filter((r) => r.status === "processing" && r.updatedAt < before)
        .sort((a, b) => +a.updatedAt - +b.updatedAt)
        .slice(0, limit)
        .map((r) => ({ ...r }));
    },
    async fail(id, attempts, reason) {
      const r = rows.get(id);
      if (r && r.status === "processing" && r.attempts === attempts) Object.assign(r, { status: "failed", error: reason });
    },
  };
  return { store, rows };
}

const job = (over: Partial<NewJob> = {}): NewJob => ({
  recordedAt: null,
  tenantId: "t1",
  kind: "text",
  mediaKey: null,
  transcript: "nasi lemak five ringgit",
  appId: null,
  userId: "u1",
  clientKey: null,
  ...over,
});

const tick = () => new Promise((r) => setImmediate(r));

test("the queue runs at most `concurrency` tasks at once, in order", async () => {
  const q = createQueue(2);
  let live = 0;
  let peak = 0;
  const order: number[] = [];
  const task = (n: number) => async () => {
    live++;
    peak = Math.max(peak, live);
    await tick();
    await tick();
    order.push(n);
    live--;
  };
  await Promise.all([1, 2, 3, 4, 5].map((n) => q.enqueue(`k${n}`, task(n))));
  assert.equal(peak, 2);
  assert.deepEqual(order, [1, 2, 3, 4, 5]);
  assert.equal(q.running, 0);
});

test("the queue runs a key once while it is queued or running", async () => {
  const q = createQueue(1);
  let runs = 0;
  const a = q.enqueue("same", async () => {
    runs++;
    await tick();
  });
  const b = q.enqueue("same", async () => {
    runs++;
  });
  assert.equal(a, b);
  await a;
  assert.equal(runs, 1);
  // Done: the key can run again (a later resume of the same capture).
  await q.enqueue("same", async () => {
    runs++;
  });
  assert.equal(runs, 2);
});

test("a failing task does not stop the queue", async () => {
  const q = createQueue(1);
  const done: string[] = [];
  await Promise.all([
    q.enqueue("bad", async () => {
      throw new Error("boom");
    }),
    q.enqueue("good", async () => {
      done.push("good");
    }),
  ]);
  assert.deepEqual(done, ["good"]);
});

test("accept is idempotent per (tenant, client key)", async () => {
  const { store, rows } = memoryStore(() => 0);
  const jobs = createCaptureJobs({ store, process: async () => {} });
  const first = await jobs.accept(job({ clientKey: "key-00000001" }));
  const again = await jobs.accept(job({ clientKey: "key-00000001" }));
  assert.equal(first.created, true);
  assert.equal(again.created, false);
  assert.equal(again.row.id, first.row.id);
  // Another tenant may use the same key; no key at all never de-duplicates.
  assert.equal((await jobs.accept(job({ tenantId: "t2", clientKey: "key-00000001" }))).created, true);
  assert.equal((await jobs.accept(job())).created, true);
  assert.equal((await jobs.accept(job())).created, true);
  assert.equal(rows.size, 4);
});

test("a scheduled capture is claimed and processed once, with the extra the route passed", async () => {
  const { store, rows } = memoryStore(() => 0);
  const seen: { attempts: number; extra: string | undefined }[] = [];
  const jobs = createCaptureJobs<string>({
    store,
    process: async (row, extra) => {
      seen.push({ attempts: row.attempts, extra });
      rows.get(row.id)!.status = "saved";
    },
  });
  const { row } = await jobs.accept(job());
  await Promise.all([jobs.schedule(row, "audio-bytes"), jobs.schedule(row, "audio-bytes")]);
  assert.deepEqual(seen, [{ attempts: 1, extra: "audio-bytes" }]);
  assert.equal(rows.get(row.id)!.status, "saved");
});

test("a throwing attempt is retried with backoff, then the capture is failed with the reason", async () => {
  const { store, rows } = memoryStore(() => 0);
  const sleeps: number[] = [];
  const logs: string[] = [];
  let calls = 0;
  const jobs = createCaptureJobs({
    store,
    maxAttempts: 3,
    retryDelayMs: 100,
    sleep: async (ms) => void sleeps.push(ms),
    log: (m) => void logs.push(m),
    process: async () => {
      calls++;
      // A failed query's message lists its bound values (drizzle: "Failed query: …\nparams: …").
      throw Object.assign(new Error("Failed query: update captures\nparams: I spent 12 on lunch,tenant-uuid"), { name: "DrizzleQueryError", cause: { code: "57014" } });
    },
  });
  const { row } = await jobs.accept(job());
  await jobs.schedule(row);
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [100, 200]);
  const r = rows.get(row.id)!;
  assert.equal(r.status, "failed");
  assert.equal(r.attempts, 3);
  assert.equal(r.error, giveUpReason(3));
  // Neither the row the Notifications page shows nor the server log carries the error's text: the log names its code.
  assert.doesNotMatch(r.error ?? "", /lunch|tenant-uuid/);
  assert.equal(logs.length, 4);
  for (const m of logs) assert.doesNotMatch(m, /lunch|tenant-uuid|Failed query|params/);
  assert.match(logs[0], /attempt 1 failed: DrizzleQueryError:57014$/);
  assert.match(logs[3], /given up after 3 attempts; last error: DrizzleQueryError:57014$/);
});

test("a retry that succeeds leaves the capture to the pipeline's outcome", async () => {
  const { store, rows } = memoryStore(() => 0);
  let calls = 0;
  const jobs = createCaptureJobs({
    store,
    sleep: async () => {},
    log: () => {},
    process: async (r) => {
      if (++calls === 1) throw new Error("network");
      rows.get(r.id)!.status = "saved";
    },
  });
  const { row } = await jobs.accept(job());
  await jobs.schedule(row);
  assert.equal(calls, 2);
  assert.equal(rows.get(row.id)!.status, "saved");
  assert.equal(rows.get(row.id)!.attempts, 2);
});

test("resume picks up only captures abandoned for longer than staleMs", async () => {
  let now = 1_000_000;
  const { store, rows } = memoryStore(() => now);
  const processed: string[] = [];
  const jobs = createCaptureJobs({
    store,
    now: () => now,
    staleMs: 60_000,
    process: async (r) => {
      processed.push(r.id);
      rows.get(r.id)!.status = "saved";
    },
  });
  // Accepted before a crash: rows exist, nothing was scheduled in this (new) process.
  const old = (await jobs.accept(job({ kind: "voice", mediaKey: "t1/captures/a.wav", transcript: "" }))).row;
  now += 30_000;
  const recent = (await jobs.accept(job())).row;
  now += 40_000; // old: 70 s untouched, recent: 40 s
  assert.equal(await jobs.resume(), 1);
  await jobs.queue.idle();
  assert.deepEqual(processed, [old.id]);
  assert.equal(rows.get(recent.id)!.status, "processing");
  now += 60_000;
  assert.equal(await jobs.resume(), 1);
  await jobs.queue.idle();
  assert.deepEqual(processed, [old.id, recent.id]);
});

test("resume fails a capture that has used every attempt, and skips one this process is already running", async () => {
  let now = 0;
  const { store, rows } = memoryStore(() => now);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const jobs = createCaptureJobs({ store, now: () => now, staleMs: 10, maxAttempts: 2, process: () => gate });
  const spent = (await jobs.accept(job())).row;
  rows.get(spent.id)!.attempts = 2; // two attempts claimed, then the server died
  const live = (await jobs.accept(job())).row;
  void jobs.schedule(live);
  await tick();
  now += 1_000;
  assert.equal(await jobs.resume(), 0);
  assert.equal(rows.get(spent.id)!.status, "failed");
  assert.match(rows.get(spent.id)!.error!, /could not be processed after 2 tries.*interrupted/);
  assert.equal(rows.get(live.id)!.attempts, 1);
  release();
  await jobs.queue.idle();
});

test("two sweeps (two instances) never start the same attempt twice", async () => {
  let now = 0;
  const { store, rows } = memoryStore(() => now);
  let calls = 0;
  const process = async (r: JobRow) => {
    calls++;
    await tick();
    rows.get(r.id)!.status = "saved";
  };
  const a = createCaptureJobs({ store, now: () => now, staleMs: 10, process });
  const b = createCaptureJobs({ store, now: () => now, staleMs: 10, process });
  await a.accept(job());
  now += 1_000;
  await Promise.all([a.resume(), b.resume()]);
  await Promise.all([a.queue.idle(), b.queue.idle()]);
  assert.equal(calls, 1);
});

// ---------- The Postgres store (needs the migrated test database: TEST_DATABASE_URL) ----------

const pgUrl = process.env.TEST_DATABASE_URL;
if (pgUrl) process.env.DATABASE_URL = pgUrl;

describe("pgCaptureStore", { skip: pgUrl ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it" }, () => {
  test("an accepted entry keeps when it was made, and the claim and the resume hand that on to the pipeline", async () => {
    const [{ db }, t, { eq }, { pgCaptureStore }] = await Promise.all([import("@/lib/db/client"), import("@/lib/db/schema"), import("drizzle-orm"), import("@/lib/ingest/capture-jobs")]);
    const [tenant] = await db.insert(t.tenants).values({ name: "recorded-at test" }).returning({ id: t.tenants.id });
    try {
      // Typed on 17 Oct at 13:00 (+08) and sent from the outbox later: the row is dated when it was made.
      const said = new Date("2026-10-17T05:00:00.000Z");
      const late = await pgCaptureStore.insert({ ...job({ tenantId: tenant.id, userId: null, clientKey: `rec-${Date.now()}` }), createdAt: said });
      assert.equal(late.row.createdAt.toISOString(), said.toISOString());
      assert.equal((await pgCaptureStore.claim(late.row.id, 0))?.createdAt.toISOString(), said.toISOString());
      const stale = await pgCaptureStore.findStale(new Date(Date.now() + 60_000), 500);
      assert.equal(stale.find((r) => r.id === late.row.id)?.createdAt.toISOString(), said.toISOString());
      // The entry a preview's "Change by voice" changes is kept, so a claim and a resume change the same one.
      const recordId = "5b0d3c1e-7a3f-4d55-9c1b-2f6e8a9b0c11";
      const aimed = await pgCaptureStore.insert({ ...job({ tenantId: tenant.id, userId: null, clientKey: `chg-${Date.now()}` }), recordId });
      assert.equal(aimed.row.recordId, recordId);
      assert.equal((await pgCaptureStore.claim(aimed.row.id, 0))?.recordId, recordId);
      // Without one, it is dated on arrival.
      const before = Date.now();
      const fresh = await pgCaptureStore.insert(job({ tenantId: tenant.id, userId: null }));
      assert.ok(Math.abs(fresh.row.createdAt.getTime() - before) < 60_000);
    } finally {
      await db.delete(t.tenants).where(eq(t.tenants.id, tenant.id));
    }
  });

  test("giving up holds a routed capture in its table with every field empty and UNREAD_NOTE; an unrouted one fails", async () => {
    const [{ db }, t, { eq }, { pgCaptureStore }, { UNREAD_NOTE }] = await Promise.all([
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("@/lib/ingest/capture-jobs"),
      import("@storelah/shared/capture/held-reason"),
    ]);
    const [tenant] = await db.insert(t.tenants).values({ name: "give-up test" }).returning({ id: t.tenants.id });
    try {
      const [app] = await db.insert(t.apps).values({ tenantId: tenant.id, slug: `money-${Date.now()}`, name: "Money", prompt: "money" }).returning({ id: t.apps.id });
      const [col] = await db.insert(t.collections).values({ tenantId: tenant.id, appId: app.id, key: "expenses", label: "Expenses" }).returning({ id: t.collections.id });
      // An attempt routed it (collection_id written at "routed") and left a partial reading on the row before it threw.
      const routed = await pgCaptureStore.insert(job({ tenantId: tenant.id, userId: null }));
      await db.update(t.captures).set({ collectionId: col.id, attempts: 3, entries: [{ item: "half read" }], decision: { model: "jev" } }).where(eq(t.captures.id, routed.row.id));
      await pgCaptureStore.fail(routed.row.id, 3, "EXTRACT timed out after 3 attempts");
      const [held] = await db.select().from(t.captures).where(eq(t.captures.id, routed.row.id));
      assert.equal(held.status, "needs_confirmation");
      assert.equal(held.collectionId, col.id);
      assert.deepEqual(held.entries, []);
      assert.equal(held.error, UNREAD_NOTE);
      assert.deepEqual(held.decision, { model: "jev", unfilled: "extract_failed" });
      assert.equal(held.stage, null);

      const lost = await pgCaptureStore.insert(job({ tenantId: tenant.id, userId: null }));
      await db.update(t.captures).set({ attempts: 3 }).where(eq(t.captures.id, lost.row.id));
      await pgCaptureStore.fail(lost.row.id, 3, "speech-to-text failed after 3 attempt(s): http_429");
      const [failed] = await db.select().from(t.captures).where(eq(t.captures.id, lost.row.id));
      assert.deepEqual([failed.status, failed.collectionId, failed.error], ["failed", null, "speech-to-text failed after 3 attempt(s): http_429"]);
      assert.equal((failed.decision as Record<string, unknown>).unfilled, undefined);
    } finally {
      await db.delete(t.tenants).where(eq(t.tenants.id, tenant.id));
    }
  });
});
