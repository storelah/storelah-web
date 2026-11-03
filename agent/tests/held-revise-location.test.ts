/**
 * "Use current location" in the held drawer's voice settle: the drawer revises the waiting entry with a place object
 * (RPC ingest.revise), then Save confirms it (ingest.confirm). The place must be accepted, saved into the record, and
 * never kept with its coordinates on the capture row. Drives registerIngestRpc with a stand-in room on the test
 * database (TEST_DATABASE_URL); skipped without one.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
process.env.DATABASE_URL = url ?? process.env.DATABASE_URL ?? "postgres://unused@127.0.0.1:1/unused";

describe("held voice settle: revise with a place, then confirm", { skip }, () => {
  type Lib = Awaited<ReturnType<typeof load>>;
  async function load() {
    const [{ db, withTenant }, t, drizzle, rpc, state, schema, held, config, contracts, trash, jobs] = await Promise.all([
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("../livekit/rpc"),
      import("../session/state"),
      import("../db/schema"),
      import("../session/held"),
      import("../config"),
      import("../contracts"),
      import("@/lib/record-trash"),
      import("@/lib/ingest/capture-jobs"),
    ]);
    return { db, withTenant, t, ...drizzle, rpc, state, schema, held, config, contracts, trash, jobs };
  }
  let lib: Lib;
  let tenantId: string;
  let runsId: string;

  before(async () => {
    lib = await load();
    const [tenant] = await lib.db.insert(lib.t.tenants).values({ name: "held revise location" }).returning({ id: lib.t.tenants.id });
    tenantId = tenant.id;
    runsId = await lib.withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(lib.t.apps).values({ tenantId, slug: `gym-${randomUUID().slice(0, 8)}`, name: "Gym", prompt: "gym" }).returning({ id: lib.t.apps.id });
      const [runs] = await tx.insert(lib.t.collections).values({ tenantId, appId: app.id, key: "runs", label: "Runs" }).returning({ id: lib.t.collections.id });
      await tx.insert(lib.t.fields).values([
        { tenantId, collectionId: runs.id, key: "distance", label: "Distance", description: "Distance", type: "number", position: 0 },
        { tenantId, collectionId: runs.id, key: "where", label: "Where", description: "Where", type: "location", position: 1 },
      ]);
      return runs.id;
    });
  });

  after(async () => {
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  test("a place object is accepted, saved into the record, and left off the capture row", async () => {
    const [cap] = await lib.withTenant(tenantId, (tx) =>
      tx.insert(lib.t.captures).values({ tenantId, kind: "voice", status: "needs_confirmation", transcript: "ran 5k", collectionId: runsId, entries: [{ distance: 5, where: null }] }).returning(),
    );
    const cfg = lib.config.agentConfig();
    const handlers: Record<string, (inv: unknown) => Promise<string>> = {};
    const room = { localParticipant: { registerRpcMethod: (name: string, fn: (inv: unknown) => Promise<string>) => void (handlers[name] = fn), sendText: async () => ({}) } } as never;
    const cache = await lib.schema.SchemaCache.create(tenantId, cfg);
    const snapshot = cache.current();
    const state = new lib.state.SessionState(cfg, tenantId, "user-1", randomUUID(), room, cache);
    const held = await lib.held.loadHeldCapture(tenantId, cap.id, snapshot);
    assert.ok(held);
    state.pending = held.pending;
    state.focus = cap.id;
    const agent = { speak: () => {}, submitText: async () => {} } as never;
    lib.rpc.registerIngestRpc(room, state, agent, () => new Set(["me"]));
    const call = async (method: string, payload: unknown) =>
      JSON.parse(await handlers[method]({ callerIdentity: "me", method, payload: JSON.stringify(payload), responseTimeout: 10_000 })) as { ok: boolean; error?: string };

    const place = { label: "Taman Tasik Titiwangsa", lat: 3.1789, lng: 101.7036, accuracy: 12 };
    const revised = await call(lib.contracts.RPC.revise, { turn_id: held.pending.turnId, data: lib.contracts.reviseData({ where: place }) });
    assert.equal(revised.ok, true, revised.error);
    assert.deepEqual(state.pending?.data.where, place, "the waiting entry holds the place");

    const bad = await call(lib.contracts.RPC.revise, { turn_id: held.pending.turnId, data: { where: { label: "x", lat: 91, lng: 0 } } });
    assert.equal(bad.ok, false, "coordinates out of range are refused");

    const confirmed = await call(lib.contracts.RPC.confirm, { turn_id: held.pending.turnId });
    assert.equal(confirmed.ok, true, confirmed.error);
    const [row] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.captures).where(lib.eq(lib.t.captures.id, cap.id)));
    assert.equal(row.status, "confirmed");
    assert.doesNotMatch(JSON.stringify([row.entries, row.extraction, row.decision]), /"lat"|"lng"/, "no coordinates on the capture row");
    const [rec] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.records).where(lib.eq(lib.t.records.id, row.recordIds[0])));
    assert.deepEqual((rec.data as { where: unknown }).where, place, "the record has the place");
    const view = await lib.jobs.captureView(tenantId, cap.id);
    assert.deepEqual((view?.capture.entries[0] as { where: unknown }).where, place, "Notifications shows it from the record");
    await lib.trash.trashRecords(tenantId, runsId, row.recordIds, "person");
    const gone = await lib.jobs.captureView(tenantId, cap.id);
    assert.doesNotMatch(JSON.stringify(gone?.capture.entries), /"lat"/);
  });

  test("a place cleared in the held voice drawer stays cleared: the capture is never located after", async () => {
    const [cap] = await lib.withTenant(tenantId, (tx) =>
      tx.insert(lib.t.captures).values({ tenantId, kind: "voice", status: "needs_confirmation", transcript: "ran 3k", collectionId: runsId, entries: [{ distance: 3, where: null }] }).returning(),
    );
    const cfg = lib.config.agentConfig();
    const handlers: Record<string, (inv: unknown) => Promise<string>> = {};
    const room = { localParticipant: { registerRpcMethod: (name: string, fn: (inv: unknown) => Promise<string>) => void (handlers[name] = fn), sendText: async () => ({}) } } as never;
    const cache = await lib.schema.SchemaCache.create(tenantId, cfg);
    const state = new lib.state.SessionState(cfg, tenantId, "user-1", randomUUID(), room, cache);
    const held = await lib.held.loadHeldCapture(tenantId, cap.id, cache.current());
    assert.ok(held);
    state.pending = held.pending;
    lib.rpc.registerIngestRpc(room, state, { speak: () => {}, submitText: async () => {} } as never, () => new Set(["me"]));
    const call = async (method: string, payload: unknown) =>
      JSON.parse(await handlers[method]({ callerIdentity: "me", method, payload: JSON.stringify(payload), responseTimeout: 10_000 })) as { ok: boolean; error?: string };
    assert.equal((await call(lib.contracts.RPC.revise, { turn_id: held.pending.turnId, data: { where: null } })).ok, true);
    assert.equal((await call(lib.contracts.RPC.confirm, { turn_id: held.pending.turnId })).ok, true);
    const [row] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.captures).where(lib.eq(lib.t.captures.id, cap.id)));
    assert.equal((row.decision as { placeSet?: boolean }).placeSet, true);
    const { locateCapture } = await import("@/lib/ingest/locate");
    assert.equal(await locateCapture(tenantId, cap.id, { lat: 3.1789, lng: 101.7036, label: "Titiwangsa" }), 0);
  });

  test("a cleared place stays the person's through a spoken answer that is asked about again, then a confirm", async () => {
    // A table with an amount, so a reply without it is asked about again.
    const { strictId } = await lib.withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(lib.t.apps).values({ tenantId, slug: `laps-${randomUUID().slice(0, 8)}`, name: "Laps", prompt: "laps" }).returning({ id: lib.t.apps.id });
      const [col] = await tx.insert(lib.t.collections).values({ tenantId, appId: app.id, key: "laps", label: "Laps" }).returning({ id: lib.t.collections.id });
      await tx.insert(lib.t.fields).values([
        { tenantId, collectionId: col.id, key: "fee", label: "Fee", description: "Fee", type: "currency", position: 0, options: { currency: "MYR" } },
        { tenantId, collectionId: col.id, key: "where", label: "Where", description: "Where", type: "location", position: 1 },
      ]);
      return { strictId: col.id };
    });
    const [cap] = await lib.withTenant(tenantId, (tx) =>
      tx.insert(lib.t.captures).values({ tenantId, kind: "voice", status: "needs_confirmation", transcript: "swam", collectionId: strictId, entries: [{ fee: null, where: null }] }).returning(),
    );
    // An amount is the one value the agent asks for (requireAmount): a reply without it is asked about again.
    const cfg = { ...lib.config.agentConfig(), requireAmount: true };
    const handlers: Record<string, (inv: unknown) => Promise<string>> = {};
    const room = { localParticipant: { registerRpcMethod: (name: string, fn: (inv: unknown) => Promise<string>) => void (handlers[name] = fn), sendText: async () => ({}) } } as never;
    const cache = await lib.schema.SchemaCache.create(tenantId, cfg);
    const state = new lib.state.SessionState(cfg, tenantId, "user-1", randomUUID(), room, cache);
    const held = await lib.held.loadHeldCapture(tenantId, cap.id, cache.current());
    assert.ok(held);
    state.pending = held.pending;
    state.focus = cap.id;
    lib.rpc.registerIngestRpc(room, state, { speak: () => {}, submitText: async () => {} } as never, () => new Set(["me"]));
    const call = async (method: string, payload: unknown) =>
      JSON.parse(await handlers[method]({ callerIdentity: "me", method, payload: JSON.stringify(payload), responseTimeout: 10_000 })) as { ok: boolean; error?: string };
    // The person cleared the place in the drawer (Use current location, then Clear).
    assert.equal((await call(lib.contracts.RPC.revise, { turn_id: held.pending.turnId, collection_id: strictId, data: { where: null } })).ok, true);
    assert.deepEqual(state.pending?.placeSetIn, [strictId]);

    // A spoken reply that does not give the fee: asked again (Jev answered, no model call here).
    const { processTurn } = await import("../session/process");
    const { parseValues } = await import("@/lib/ingest/parse");
    const text = "the pool was cold";
    const turnId = state.nextTurnId("voice");
    const turn = state.turnState(turnId, text, "voice");
    const parsed = parseValues(text, { today: turn.today, now: turn.now, timeZone: cfg.timeZone });
    const yes = (choice: string) => ({ choice, probabilities: { [choice]: 1 }, confidence: 1 });
    const routerCall = { turnId, transcript: text, parsed, answers: { intent: yes("ingest"), answers_pending: yes("yes") }, error: null, model: "test", ms: 1 };
    const fired = { turnId, text, norm: text, turn, parsed, promise: Promise.resolve(routerCall), controller: new AbortController(), firedAt: Date.now() };
    const outcome = await processTurn(state, { turnId, text, source: "voice", t0: Date.now(), fired: fired as never });
    assert.equal((outcome as { route?: string }).route, "clarify", JSON.stringify(outcome));
    assert.deepEqual(state.pending?.placeSetIn, [strictId], "asked again: the cleared place is still the person's");

    // Saved with the fee typed in the drawer.
    assert.equal((await call(lib.contracts.RPC.revise, { turn_id: state.pending!.turnId, data: { fee: 12 } })).ok, true);
    assert.equal((await call(lib.contracts.RPC.confirm, { turn_id: state.pending!.turnId })).ok, true);
    const [row] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.captures).where(lib.eq(lib.t.captures.id, cap.id)));
    assert.equal((row.decision as { placeSet?: boolean }).placeSet, true);
    const { locateCapture } = await import("@/lib/ingest/locate");
    assert.equal(await locateCapture(tenantId, cap.id, { lat: 3.1789, lng: 101.7036, label: "Titiwangsa" }), 0);
  });

  test("a place touched in one table does not stop the entry being located when it is saved to another", async () => {
    const { otherId } = await lib.withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(lib.t.apps).values({ tenantId, slug: `hikes-${randomUUID().slice(0, 8)}`, name: "Hikes", prompt: "hikes" }).returning({ id: lib.t.apps.id });
      const [col] = await tx.insert(lib.t.collections).values({ tenantId, appId: app.id, key: "hikes", label: "Hikes" }).returning({ id: lib.t.collections.id });
      await tx.insert(lib.t.fields).values([
        { tenantId, collectionId: col.id, key: "km", label: "Km", description: "Km", type: "number", position: 0 },
        { tenantId, collectionId: col.id, key: "where", label: "Where", description: "Where", type: "location", position: 1 },
      ]);
      return { otherId: col.id };
    });
    const [cap] = await lib.withTenant(tenantId, (tx) =>
      tx.insert(lib.t.captures).values({ tenantId, kind: "voice", status: "needs_confirmation", transcript: "walked 4k", collectionId: runsId, entries: [{ distance: 4, where: null }] }).returning(),
    );
    const cfg = lib.config.agentConfig();
    const handlers: Record<string, (inv: unknown) => Promise<string>> = {};
    const room = { localParticipant: { registerRpcMethod: (name: string, fn: (inv: unknown) => Promise<string>) => void (handlers[name] = fn), sendText: async () => ({}) } } as never;
    const cache = await lib.schema.SchemaCache.create(tenantId, cfg);
    const state = new lib.state.SessionState(cfg, tenantId, "user-1", randomUUID(), room, cache);
    const held = await lib.held.loadHeldCapture(tenantId, cap.id, cache.current());
    assert.ok(held);
    state.pending = held.pending;
    lib.rpc.registerIngestRpc(room, state, { speak: () => {}, submitText: async () => {} } as never, () => new Set(["me"]));
    const call = async (method: string, payload: unknown) =>
      JSON.parse(await handlers[method]({ callerIdentity: "me", method, payload: JSON.stringify(payload), responseTimeout: 10_000 })) as { ok: boolean; error?: string };
    // The place cleared under Runs, then the entry moved to Hikes and saved there.
    assert.equal((await call(lib.contracts.RPC.revise, { turn_id: held.pending.turnId, collection_id: runsId, data: { where: null } })).ok, true);
    assert.deepEqual(state.pending?.placeSetIn, [runsId]);
    assert.equal((await call(lib.contracts.RPC.revise, { turn_id: held.pending.turnId, collection_id: otherId })).ok, true);
    assert.deepEqual(state.pending?.placeSetIn, [runsId], "Hikes is not marked: only Runs is");
    assert.equal((await call(lib.contracts.RPC.confirm, { turn_id: held.pending.turnId })).ok, true);
    const [row] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.captures).where(lib.eq(lib.t.captures.id, cap.id)));
    assert.equal((row.decision as { placeSet?: boolean }).placeSet, undefined);
    const { locateCapture } = await import("@/lib/ingest/locate");
    assert.equal(await locateCapture(tenantId, cap.id, { lat: 3.1789, lng: 101.7036, label: "Titiwangsa" }), 1);
  });

  /** A held session on a capture in `tableId`, with `requireAmount` so a spoken reply without an amount is asked again. */
  async function session(tableId: string) {
    const [cap] = await lib.withTenant(tenantId, (tx) =>
      tx.insert(lib.t.captures).values({ tenantId, kind: "voice", status: "needs_confirmation", transcript: "rode", collectionId: tableId, entries: [{ fee: null, where: null }] }).returning(),
    );
    const cfg = { ...lib.config.agentConfig(), requireAmount: true };
    const handlers: Record<string, (inv: unknown) => Promise<string>> = {};
    const room = { localParticipant: { registerRpcMethod: (name: string, fn: (inv: unknown) => Promise<string>) => void (handlers[name] = fn), sendText: async () => ({}) } } as never;
    const cache = await lib.schema.SchemaCache.create(tenantId, cfg);
    const state = new lib.state.SessionState(cfg, tenantId, "user-1", randomUUID(), room, cache);
    const held = await lib.held.loadHeldCapture(tenantId, cap.id, cache.current());
    assert.ok(held);
    state.pending = held.pending;
    state.focus = cap.id;
    lib.rpc.registerIngestRpc(room, state, { speak: () => {}, submitText: async () => {} } as never, () => new Set(["me"]));
    const call = async (method: string, payload: unknown) =>
      JSON.parse(await handlers[method]({ callerIdentity: "me", method, payload: JSON.stringify(payload), responseTimeout: 10_000 })) as { ok: boolean; error?: string };
    const { processTurn } = await import("../session/process");
    const { parseValues } = await import("@/lib/ingest/parse");
    /** A spoken reply with fixed Jev answers (no model call): about the waiting entry, no amount in it. */
    const say = async (text: string) => {
      const turnId = state.nextTurnId("voice");
      const turn = state.turnState(turnId, text, "voice");
      const parsed = parseValues(text, { today: turn.today, now: turn.now, timeZone: cfg.timeZone });
      const yes = (choice: string) => ({ choice, probabilities: { [choice]: 1 }, confidence: 1 });
      const routerCall = { turnId, transcript: text, parsed, answers: { intent: yes("ingest"), answers_pending: yes("yes") }, error: null, model: "test", ms: 1 };
      const fired = { turnId, text, norm: text, turn, parsed, promise: Promise.resolve(routerCall), controller: new AbortController(), firedAt: Date.now() };
      return processTurn(state, { turnId, text, source: "voice", t0: Date.now(), fired: fired as never });
    };
    return { cap, state, call, say };
  }
  async function twoTables() {
    return lib.withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(lib.t.apps).values({ tenantId, slug: `trips-${randomUUID().slice(0, 8)}`, name: "Trips", prompt: "trips" }).returning({ id: lib.t.apps.id });
      const ids: string[] = [];
      for (const [key, label] of [["rides", "Rides"], ["treks", "Treks"]]) {
        const [col] = await tx.insert(lib.t.collections).values({ tenantId, appId: app.id, key, label, position: ids.length }).returning({ id: lib.t.collections.id });
        await tx.insert(lib.t.fields).values([
          { tenantId, collectionId: col.id, key: "fee", label: "Fee", description: "Fee", type: "currency", position: 0, options: { currency: "MYR" } },
          { tenantId, collectionId: col.id, key: "where", label: "Where", description: "Where", type: "location", position: 1 },
        ]);
        ids.push(col.id);
      }
      return { rides: ids[0], treks: ids[1] };
    });
  }
  const placeSetOn = async (captureId: string) => {
    const [row] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.captures).where(lib.eq(lib.t.captures.id, captureId)));
    return (row.decision as { placeSet?: boolean }).placeSet;
  };
  const locate = async (captureId: string) => (await import("@/lib/ingest/locate")).locateCapture(tenantId, captureId, { lat: 3.1789, lng: 101.7036, label: "Titiwangsa" });

  test("a place cleared in one table stays the person's after a round trip through another table (picks)", async () => {
    const { rides, treks } = await twoTables();
    const { cap, state, call } = await session(rides);
    const turn = state.pending!.turnId;
    assert.equal((await call(lib.contracts.RPC.revise, { turn_id: turn, collection_id: rides, data: { where: null } })).ok, true);
    assert.equal((await call(lib.contracts.RPC.revise, { turn_id: turn, collection_id: treks })).ok, true);
    assert.equal((await call(lib.contracts.RPC.revise, { turn_id: turn, collection_id: rides, data: { fee: 5 } })).ok, true);
    assert.deepEqual(state.pending?.placeSetIn, [rides]);
    assert.equal((await call(lib.contracts.RPC.confirm, { turn_id: turn })).ok, true);
    assert.equal(await placeSetOn(cap.id), true);
    assert.equal(await locate(cap.id), 0);
  });

  test("a place cleared in one table stays the person's through spoken answers asked again in another table and back", async () => {
    const { rides, treks } = await twoTables();
    const { cap, state, call, say } = await session(rides);
    const turn = state.pending!.turnId;
    assert.equal((await call(lib.contracts.RPC.revise, { turn_id: turn, collection_id: rides, data: { where: null } })).ok, true);
    assert.equal((await call(lib.contracts.RPC.revise, { turn_id: turn, collection_id: treks })).ok, true);
    assert.equal(((await say("it was a long trek")) as { route?: string }).route, "clarify");
    assert.deepEqual(state.pending?.placeSetIn, [rides], "kept while asked about Treks");
    assert.equal((await call(lib.contracts.RPC.revise, { turn_id: turn, collection_id: rides })).ok, true);
    assert.equal(((await say("no, it was a ride")) as { route?: string }).route, "clarify");
    assert.deepEqual(state.pending?.placeSetIn, [rides], "and back in Rides");
    assert.equal((await call(lib.contracts.RPC.revise, { turn_id: turn, data: { fee: 8 } })).ok, true);
    assert.equal((await call(lib.contracts.RPC.confirm, { turn_id: turn })).ok, true);
    assert.equal(await placeSetOn(cap.id), true);
    assert.equal(await locate(cap.id), 0);
  });
});
