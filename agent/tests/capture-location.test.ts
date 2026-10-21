/**
 * Location tagging on the server: a place said in a capture sends it to the LLM (llmReason "place said"), and
 * POST /api/captures/:id { action: "locate" } (src/lib/ingest/locate.ts) fills the empty place of the entries a capture
 * saved, keeps a place the person said (coordinates only when it is the same place), changes a held capture's rows, and
 * never stores anything for a table without a location field.
 *
 * The database part needs a migrated throwaway Postgres (TEST_DATABASE_URL, e.g. the test database on 5499) and is
 * skipped without one; it creates one workspace and deletes it when it ends.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : "set TEST_DATABASE_URL to a migrated throwaway Postgres to run it";
process.env.DATABASE_URL = url ?? process.env.DATABASE_URL ?? "postgres://unused@127.0.0.1:1/unused";

const { llmReason } = await import("@/lib/ingest/plan");
const { buildRecord } = await import("@/lib/ingest/record");
const { parseValues } = await import("@/lib/ingest/parse");

const CFG = { spanWords: 8, noteWords: 40, label: 0.5, pick: 0.6 };
const CLOCK = { today: "2026-10-19", now: "2026-10-19T08:00:00+08:00" };
const field = (key: string, type: string, options: Record<string, unknown> = {}) =>
  ({ id: key, key, label: key, type, options, description: "", required: false, position: 0 }) as never;
const RUNS = {
  key: "c0",
  label: "Runs",
  requiredFieldKeys: [],
  fields: [field("date", "date", { defaultNow: true }), field("distance", "number", { unit: "km" }), field("duration", "number", { unit: "min" }), field("where", "location"), field("note", "text")],
} as never;

function reason(text: string) {
  const parsed = parseValues(text, { ...CLOCK, timeZone: "Asia/Kuala_Lumpur" });
  const built = buildRecord(RUNS, text, parsed, null, CFG, CLOCK);
  return llmReason(RUNS, text, parsed, built, CFG);
}

test("a place said for a table that keeps one goes to the extraction; no place stays on the fast path", () => {
  assert.equal(reason("ran 5 km at KLCC Park in 28 minutes"), "place said");
  assert.equal(reason("5k kat Titiwangsa, 30 minutes"), "place said");
  assert.equal(reason("ran 5 km in Bangsar, 30 minutes"), "place said");
  assert.equal(reason("ran 5 km in 28 minutes"), null);
  assert.equal(reason("ran 5 km in the morning, 28 minutes"), null, "'in the morning' is not a place");
});

test("a failed write is logged by name and code only, never the query's values (a place's coordinates)", async () => {
  const { failureCode } = await import("@/lib/ingest/capture-log");
  class DrizzleQueryError extends Error {
    constructor() {
      super('Failed query: insert into "records" ("data") values ($1)\nparams: {"where":{"label":"Home","lat":3.1789,"lng":101.7036}}');
      this.cause = Object.assign(new Error("duplicate key value"), { code: "23505" });
    }
  }
  const logged = failureCode(new DrizzleQueryError());
  assert.equal(logged, "DrizzleQueryError:23505");
  assert.doesNotMatch(String(logged), /3\.17|101\.70|params|Home/);
  const { failureLog } = await import("@/lib/ingest/capture-log");
  assert.equal(failureLog(new DrizzleQueryError()), "DrizzleQueryError:23505", "a query error: no frames either");
  const plain = failureLog(new TypeError("Cannot read properties of undefined (reading 'lat') at Home 3.1789"));
  assert.match(plain, /^TypeError \(at .+\)$/, "where it broke, for debugging");
  assert.doesNotMatch(plain, /3\.1789|Home|Cannot read/, "never the message");
  const sneaky = failureLog(new Error("bad\nat 3.17890, 101.70360"));
  assert.doesNotMatch(sneaky, /3\.17890|101\.70360|bad/, "a message line starting with 'at ' is not a frame");
  assert.match(sneaky, /^Error/);
});

describe("locate: the device's place on a capture's entries", { skip }, () => {
  type Lib = Awaited<ReturnType<typeof load>>;
  async function load() {
    const [{ db, withTenant }, t, drizzle, locate, pipeline, jobs, trash] = await Promise.all([
      import("@/lib/db/client"),
      import("@/lib/db/schema"),
      import("drizzle-orm"),
      import("@/lib/ingest/locate"),
      import("@/lib/ai/pipeline"),
      import("@/lib/ingest/capture-jobs"),
      import("@/lib/record-trash"),
    ]);
    const [write, heldSession, records] = await Promise.all([import("../db/write"), import("../session/held"), import("@/lib/records")]);
    return { db, withTenant, t, ...drizzle, ...locate, pipeline, jobs, trash, write, heldSession, records };
  }
  let lib: Lib;
  let tenantId: string;
  let runsId: string;
  let notesId: string;
  const TITIWANGSA = { lat: 3.1789, lng: 101.7036, accuracy: 12, label: "Taman Tasik Titiwangsa, Kuala Lumpur" };

  before(async () => {
    lib = await load();
    const { db, withTenant, t } = lib;
    const [tenant] = await db.insert(t.tenants).values({ name: "location test" }).returning({ id: t.tenants.id });
    tenantId = tenant.id;
    await withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(t.apps).values({ tenantId, slug: `gym-${randomUUID().slice(0, 8)}`, name: "Gym", prompt: "gym" }).returning({ id: t.apps.id });
      const [runs] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "runs", label: "Runs" }).returning({ id: t.collections.id });
      const [notes] = await tx.insert(t.collections).values({ tenantId, appId: app.id, key: "notes", label: "Notes", position: 1 }).returning({ id: t.collections.id });
      runsId = runs.id;
      notesId = notes.id;
      await tx.insert(t.fields).values([
        { tenantId, collectionId: runs.id, key: "distance", label: "Distance", description: "Distance", type: "number", position: 0 },
        { tenantId, collectionId: runs.id, key: "where", label: "Where", description: "Where", type: "location", position: 1 },
        { tenantId, collectionId: notes.id, key: "text", label: "Text", description: "Text", type: "text", position: 0 },
      ]);
    });
  });

  after(async () => {
    if (tenantId) await lib.db.delete(lib.t.tenants).where(lib.eq(lib.t.tenants.id, tenantId));
    await lib.db.$client.end();
  });

  async function saved(collectionId: string, rows: Record<string, unknown>[]) {
    const { withTenant, t } = lib;
    return withTenant(tenantId, async (tx) => {
      const recs = await tx.insert(t.records).values(rows.map((data) => ({ tenantId, collectionId, data, source: "voice" }))).returning({ id: t.records.id });
      const [cap] = await tx
        .insert(t.captures)
        .values({ tenantId, kind: "text", status: "saved", transcript: "ran", collectionId, entries: rows, recordIds: recs.map((r) => r.id) })
        .returning({ id: t.captures.id });
      return { captureId: cap.id, recordIds: recs.map((r) => r.id) };
    });
  }
  const recordData = (id: string) =>
    lib.withTenant(tenantId, async (tx) => (await tx.select({ data: lib.t.records.data }).from(lib.t.records).where(lib.eq(lib.t.records.id, id)))[0].data as Record<string, unknown>);

  /** The capture row as stored, and whether any of its rows (or suggestion rows) still holds coordinates. */
  async function captureRow(id: string) {
    const [cap] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.captures).where(lib.eq(lib.t.captures.id, id)));
    return { cap, coords: /"lat"|"lng"/.test(JSON.stringify([cap.entries, cap.decision])) };
  }
  const viewPlace = async (id: string) =>
    ((await lib.jobs.captureView(tenantId, id))?.capture.entries?.[0] as { where?: unknown } | undefined)?.where ?? null;

  test("a saved run gets the place in its record only; Notifications reads it from there, and it goes with the entry", async () => {
    const { captureId, recordIds } = await saved(runsId, [{ distance: 5, where: null }]);
    assert.equal(await lib.locateCapture(tenantId, captureId, TITIWANGSA), 1);
    assert.deepEqual((await recordData(recordIds[0])).where, { label: TITIWANGSA.label, lat: 3.1789, lng: 101.7036, accuracy: 12 });
    assert.equal((await recordData(recordIds[0])).distance, 5, "the other values are untouched");
    assert.equal((await captureRow(captureId)).coords, false, "never stored on the capture row");
    assert.deepEqual(await viewPlace(captureId), { label: TITIWANGSA.label, lat: 3.1789, lng: 101.7036, accuracy: 12 }, "the detail's Where link");
    assert.equal(await lib.locateCapture(tenantId, captureId, TITIWANGSA), 0, "a second call changes nothing");
    // Scenario B: the run is deleted. Nothing of its place is left on the capture or in what Notifications shows.
    await lib.trash.trashRecords(tenantId, runsId, recordIds);
    assert.equal((await captureRow(captureId)).coords, false);
    assert.equal(await viewPlace(captureId), null);
  });

  const heldCapture = (rows: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
    lib.withTenant(tenantId, async (tx) =>
      (
        await tx
          .insert(lib.t.captures)
          .values({ tenantId, kind: "voice", status: "needs_confirmation", transcript: "ran", collectionId: runsId, entries: rows, decision: { suggestions: [{ collectionId: runsId, entries: rows }] }, ...extra })
          .returning()
      )[0],
    );
  const runsTable = async (collectionId = runsId) => {
    const [col] = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.collections).where(lib.eq(lib.t.collections.id, collectionId)));
    const fields = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.fields).where(lib.eq(lib.t.fields.collectionId, collectionId)));
    return { collectionId, collectionKey: col.key, key: col.key, label: col.label, app: { id: col.appId, name: "Gym", slug: "gym" }, fields } as never;
  };

  test("a held capture is never located, and discarding it leaves no place (scenario A)", async () => {
    const cap = await heldCapture([{ distance: 5, where: null }]);
    assert.equal(await lib.locateCapture(tenantId, cap.id, TITIWANGSA), 0, "held: located only once saved");
    assert.equal((await captureRow(cap.id)).coords, false);
    await lib.pipeline.discardCapture(tenantId, cap.id);
    const after = await captureRow(cap.id);
    assert.equal(after.cap.status, "discarded");
    assert.equal(after.coords, false);
  });

  test("a held capture saved in the picker is located then: the record gets the place, the capture row none", async () => {
    const cap = await heldCapture([{ distance: 4, where: null }]);
    const res = await lib.pipeline.confirmCapture(tenantId, cap.id, []);
    assert.ok(res.ok);
    assert.equal(await lib.locateCapture(tenantId, cap.id, TITIWANGSA), 1, "confirmed: its record is located");
    assert.equal(((await recordData(res.recordIds[0])).where as { lat: number }).lat, 3.1789);
    assert.equal((await captureRow(cap.id)).coords, false);
    assert.equal(((await viewPlace(cap.id)) as { lat: number }).lat, 3.1789);
    await lib.trash.trashRecords(tenantId, runsId, res.recordIds);
    assert.equal((await captureRow(cap.id)).coords, false);
    assert.equal(await viewPlace(cap.id), null);
  });

  test("held, then saved by the voice agent (writeRecord): no coordinates on the capture row, before or after trashing", async () => {
    const cap = await heldCapture([{ distance: 5, where: null }]);
    assert.equal(await lib.locateCapture(tenantId, cap.id, TITIWANGSA), 0);
    const table = await runsTable();
    const held = await lib.heldSession.loadHeldCapture(tenantId, cap.id, { tables: [table] } as never);
    assert.ok(held, "the voice session picks the held capture up");
    assert.doesNotMatch(JSON.stringify(held), /"lat"/, "seeded without a device place");
    // Even a session that carries a device place in what it saves (any future path) stores none on the capture row.
    const data = { distance: 5, where: { label: "Titiwangsa Lake", lat: 3.1789, lng: 101.7036, said: true } };
    const res = await lib.write.writeRecord({
      tenantId, sessionId: randomUUID(), turnId: held.pending.turnId, table, data, source: "voice", transcript: "ran 5k",
      routeInfo: {}, confidence: 1, timings: {}, answersTurnId: held.pending.turnId, heldCaptureId: cap.id,
    } as never);
    const row = await captureRow(cap.id);
    assert.equal(row.cap.status, "confirmed");
    assert.equal(row.coords, false);
    assert.deepEqual((row.cap.entries[0] as { where: unknown }).where, { label: "Titiwangsa Lake" }, "the person's words stay");
    assert.equal(((await recordData(res.recordId)).where as { lat: number }).lat, 3.1789, "the record keeps the place");
    await lib.trash.trashRecords(tenantId, runsId, [res.recordId]);
    assert.equal((await captureRow(cap.id)).coords, false);
    assert.doesNotMatch(JSON.stringify(await viewPlace(cap.id)), /"lat"/);
  });

  test("moving a located record (voice agent) puts no coordinates on the capture row, and patches only its own row", async () => {
    const { captureId, recordIds } = await saved(runsId, [{ distance: 5, where: null }, { distance: 2, where: null }]);
    assert.equal(await lib.locateCapture(tenantId, captureId, TITIWANGSA), 2);
    const walks = await lib.withTenant(tenantId, async (tx) => {
      const [app] = await tx.select({ appId: lib.t.collections.appId }).from(lib.t.collections).where(lib.eq(lib.t.collections.id, runsId));
      const [col] = await tx.insert(lib.t.collections).values({ tenantId, appId: app.appId, key: `walks_${randomUUID().slice(0, 6)}`, label: "Walks", position: 2 }).returning();
      await tx.insert(lib.t.fields).values([
        { tenantId, collectionId: col.id, key: "distance", label: "Distance", description: "Distance", type: "number", position: 0 },
        { tenantId, collectionId: col.id, key: "where", label: "Where", description: "Where", type: "location", position: 1 },
      ]);
      return col.id;
    });
    const moved = await lib.write.moveRecord(tenantId, recordIds[0], walks, await runsTable(walks));
    assert.ok(moved);
    assert.equal(((moved.data.where ?? {}) as { lat?: number }).lat, 3.1789, "the moved record keeps its place");
    const row = await captureRow(captureId);
    assert.equal(row.coords, false);
    assert.equal(row.cap.entries.length, 2, "the other row is kept");
    assert.equal((row.cap.entries[1] as { distance: number }).distance, 2);
    await lib.trash.trashRecords(tenantId, walks, [recordIds[0]]);
    assert.equal((await captureRow(captureId)).coords, false);
  });

  test("a capture row written before this change is read without its device places", async () => {
    const [cap] = await lib.withTenant(tenantId, (tx) =>
      tx
        .insert(lib.t.captures)
        .values({ tenantId, kind: "text", status: "discarded", transcript: "old", collectionId: runsId, entries: [{ distance: 1, where: { label: "Home", lat: 3.1, lng: 101.5 } }] })
        .returning(),
    );
    assert.equal(await viewPlace(cap.id), null);
  });

  test("a place said elsewhere keeps its words and gets no coordinates", async () => {
    const { captureId, recordIds } = await saved(runsId, [{ distance: 5, where: { label: "KLCC Park" } }]);
    assert.equal(await lib.locateCapture(tenantId, captureId, TITIWANGSA), 0);
    assert.deepEqual((await recordData(recordIds[0])).where, { label: "KLCC Park" });
  });

  test("a table without a location field never stores the position", async () => {
    const { captureId, recordIds } = await saved(notesId, [{ text: "hello" }]);
    assert.equal(await lib.locateCapture(tenantId, captureId, TITIWANGSA), 0);
    assert.deepEqual(await recordData(recordIds[0]), { text: "hello" });
  });

  test("a capture made over 10 minutes ago gets no place: where the phone is now is not where it was made", async () => {
    const { captureId, recordIds } = await saved(runsId, [{ distance: 5, where: null }]);
    await lib.withTenant(tenantId, (tx) =>
      tx.update(lib.t.captures).set({ createdAt: new Date(Date.now() - 11 * 60_000) }).where(lib.eq(lib.t.captures.id, captureId)),
    );
    assert.equal(await lib.locateCapture(tenantId, captureId, TITIWANGSA), 0);
    assert.equal((await recordData(recordIds[0])).where, null);
  });
  test("a custom view's filter on a place matches its words, never its coordinates", async () => {
    const kiara = await saved(runsId, [{ distance: 9, where: { label: "Bukit Kiara Trail", lat: 3.1425, lng: 101.6316 } }]);
    assert.ok(kiara.recordIds.length);
    const fields = await lib.withTenant(tenantId, (tx) => tx.select().from(lib.t.fields).where(lib.eq(lib.t.fields.collectionId, runsId)));
    const col = { id: runsId, dateFieldKey: null, fields };
    const count = async (op: "contains" | "eq", value: string) => {
      const out = await lib.records.customData(tenantId, col as never, [{ name: "n", kind: "value", aggregate: "count", filters: [{ field: "where", op, value }] }] as never);
      return (out.n as { value: number }).value;
    };
    assert.equal(await count("contains", "kiara"), 1);
    assert.equal(await count("contains", "101.6316"), 0, "coordinates are not words");
    assert.equal(await count("contains", "label"), 0, "nor the JSON's keys");
    assert.equal(await count("eq", "Bukit Kiara Trail"), 1);
  });
  test("charts group by a place's words and tables sort by them, never by the coordinates", async () => {
    const { visitsId, fields } = await lib.withTenant(tenantId, async (tx) => {
      // An app of its own: the Gym app above is at its 3 tables.
      const [app] = await tx.insert(lib.t.apps).values({ tenantId, slug: `visits-${randomUUID().slice(0, 8)}`, name: "Visits", prompt: "visits" }).returning({ appId: lib.t.apps.id });
      const [col] = await tx.insert(lib.t.collections).values({ tenantId, appId: app.appId, key: "visits", label: "Visits" }).returning();
      const fields = await tx.insert(lib.t.fields).values([{ tenantId, collectionId: col.id, key: "where", label: "Where", description: "Where", type: "location", position: 0 }]).returning();
      await tx.insert(lib.t.records).values([
        { tenantId, collectionId: col.id, data: { where: { label: "KLCC Park", lat: 3.1554, lng: 101.7145 } } },
        { tenantId, collectionId: col.id, data: { where: { label: "KLCC Park", lat: 3.1561, lng: 101.7139 } } },
        { tenantId, collectionId: col.id, data: { where: { label: "Bukit Kiara", lat: 3.2, lng: 101.63 } } },
      ]);
      return { visitsId: col.id, fields };
    });
    const col = { id: visitsId, dateFieldKey: null, fields };
    const points = await lib.records.chartSeries(tenantId, col as never, { collection: "visits", kind: "bar", x: { field: "where", bucket: "value" }, y: { aggregate: "count" } } as never);
    assert.deepEqual(
      Object.fromEntries(points.map((p) => [p.label, p.value])),
      { "KLCC Park": 2, "Bukit Kiara": 1 },
      "one bucket per place, labelled by its words",
    );
    const page = await lib.records.tablePage(tenantId, col as never, { collection: "visits", columns: ["where"], sort: { field: "where", direction: "asc" } } as never);
    assert.deepEqual(
      page.rows.map((r) => (r.data.where as { label: string }).label),
      ["Bukit Kiara", "KLCC Park", "KLCC Park"],
      "sorted by the words (by latitude it would start with KLCC Park)",
    );
  });
  test("a held capture recorded long ago but uploaded just now is not located when it is saved (recorded_at)", async () => {
    const cap = await heldCapture([{ distance: 5, where: null }], { recordedAt: new Date(Date.now() - 2 * 3600_000) });
    const res = await lib.pipeline.confirmCapture(tenantId, cap.id, []);
    assert.ok(res.ok);
    assert.equal(await lib.locateCapture(tenantId, cap.id, TITIWANGSA), 0, "where the phone is now is not where it was recorded");
    assert.equal((await recordData(res.recordIds[0])).where, null);
    // The same capture recorded a moment ago is located.
    const fresh = await heldCapture([{ distance: 3, where: null }], { recordedAt: new Date(Date.now() - 60_000) });
    const ok = await lib.pipeline.confirmCapture(tenantId, fresh.id, []);
    assert.ok(ok.ok);
    assert.equal(await lib.locateCapture(tenantId, fresh.id, TITIWANGSA), 1);
  });

  test("the upload route's store keeps the recording time it was given", async () => {
    const { pgCaptureStore } = lib.jobs;
    const at = new Date(Date.now() - 30 * 60_000);
    const { row } = await pgCaptureStore.insert({ tenantId, userId: null, kind: "text", mediaKey: null, transcript: "ran 2k", appId: null, clientKey: `k${randomUUID().slice(0, 12)}`, recordedAt: at });
    assert.equal(row.recordedAt?.getTime(), at.getTime());
  });

  test("a stale value elsewhere in the record does not cost it its place", async () => {
    const { captureId, recordIds } = await saved(runsId, [{ distance: "not a number", where: null }]);
    assert.equal(await lib.locateCapture(tenantId, captureId, TITIWANGSA), 1);
    assert.equal(((await recordData(recordIds[0])).where as { lat: number }).lat, 3.1789);
  });
  test("the voice tools fold every nameless place into one group and never read coordinates out", async () => {
    const tools = await import("../llm/tools");
    const schemaMod = await import("../db/schema");
    const cfg = (await import("../config")).agentConfig();
    const { visitsId } = await lib.withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(lib.t.apps).values({ tenantId, slug: `walks-${randomUUID().slice(0, 8)}`, name: "Walks", prompt: "walks" }).returning({ id: lib.t.apps.id });
      const [col] = await tx.insert(lib.t.collections).values({ tenantId, appId: app.id, key: "walks", label: "Walks" }).returning();
      await tx.insert(lib.t.fields).values([{ tenantId, collectionId: col.id, key: "where", label: "Where", description: "Where", type: "location", position: 0 }]);
      await tx.insert(lib.t.records).values([
        { tenantId, collectionId: col.id, data: { where: { label: "3.17890, 101.70360", lat: 3.1789, lng: 101.7036 } } },
        { tenantId, collectionId: col.id, data: { where: { label: "3.15540, 101.71450", lat: 3.1554, lng: 101.7145 } } },
        { tenantId, collectionId: col.id, data: { where: { label: "5QG4+8R", lat: 3.1561, lng: 101.7139 } } },
        { tenantId, collectionId: col.id, data: { where: { label: "KLCC Park", lat: 3.1554, lng: 101.7145 } } },
      ]);
      return { visitsId: col.id };
    });
    assert.ok(visitsId);
    const cache = await schemaMod.SchemaCache.create(tenantId, cfg);
    const deps = { tenantId, schema: () => cache.current(), timeZone: "Asia/Kuala_Lumpur" };
    const summary = await tools.getSummary(deps, { table: "Walks", period: "all", metric: "count", group_by: "where" });
    assert.match(summary, /a place with no name: 3 \(3\)/, summary);
    assert.match(summary, /KLCC Park: 1/);
    assert.doesNotMatch(summary, /\d+\.\d{3,}|\+8R/);
    const listed = await tools.getRecords(deps, { table: "Walks", limit: 10 });
    assert.doesNotMatch(listed, /\d+\.\d{3,}|\+8R/, listed);
  });
  test("a place the person cleared before saving is never filled in afterwards; an untouched one still is", async () => {
    // Use current location, then Clear, then Save: the held picker sends the cleared row and placeSet.
    const cleared = await heldCapture([{ distance: 5, where: null }]);
    const res = await lib.pipeline.confirmCapture(tenantId, cleared.id, [{ distance: 5, where: null }], undefined, { placeSet: true });
    assert.ok(res.ok);
    assert.equal(await lib.locateCapture(tenantId, cleared.id, TITIWANGSA), 0);
    assert.equal((await recordData(res.recordIds[0])).where, null);
    const untouched = await heldCapture([{ distance: 6, where: null }]);
    const ok = await lib.pipeline.confirmCapture(tenantId, untouched.id, [{ distance: 6, where: null }]);
    assert.ok(ok.ok);
    assert.equal(await lib.locateCapture(tenantId, untouched.id, TITIWANGSA), 1);
  });
  test("get_summary merges groups that read the same, an average weighted by its values: {10, null} and {4} make 7", async () => {
    const tools = await import("../llm/tools");
    const schemaMod = await import("../db/schema");
    const cfg = (await import("../config")).agentConfig();
    await lib.withTenant(tenantId, async (tx) => {
      const [app] = await tx.insert(lib.t.apps).values({ tenantId, slug: `swims-${randomUUID().slice(0, 8)}`, name: "Swims", prompt: "swims" }).returning({ id: lib.t.apps.id });
      const [col] = await tx.insert(lib.t.collections).values({ tenantId, appId: app.id, key: "swims", label: "Swims" }).returning();
      await tx.insert(lib.t.fields).values([
        { tenantId, collectionId: col.id, key: "mins", label: "Minutes", description: "Minutes", type: "number", position: 0 },
        { tenantId, collectionId: col.id, key: "where", label: "Where", description: "Where", type: "location", position: 1 },
      ]);
      // "Kuala Lumpur" and a Plus Code plus "Kuala Lumpur": two groups in SQL, one place in words.
      await tx.insert(lib.t.records).values([
        { tenantId, collectionId: col.id, data: { mins: 10, where: { label: "Kuala Lumpur" } } },
        { tenantId, collectionId: col.id, data: { mins: null, where: { label: "Kuala Lumpur" } } },
        { tenantId, collectionId: col.id, data: { mins: 4, where: { label: "5QG4+8R Kuala Lumpur", lat: 3.15, lng: 101.71 } } },
      ]);
    });
    const cache = await schemaMod.SchemaCache.create(tenantId, cfg);
    const deps = { tenantId, schema: () => cache.current(), timeZone: "Asia/Kuala_Lumpur" };
    const out = await tools.getSummary(deps, { table: "Swims", period: "all", metric: "avg", field: "mins", group_by: "where" });
    assert.match(out, /Kuala Lumpur: 7 \(3\)/, out);
    assert.equal(out.match(/Kuala Lumpur/g)?.length, 1, "one group");
  });
});
