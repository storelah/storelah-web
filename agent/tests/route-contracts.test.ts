/**
 * The body checks the routes now take from the shared contracts (src/lib/route-checks.ts) against the inline checks
 * they replaced, copied here as references: PUT /api/apps/[slug]/components/order (`ids`) and POST /api/captures/[id]
 * (`action`). Every fixture must get the same answer. The one intended difference: a JSON `null` body made the old
 * code throw (500); it now gets the 400 every other bad body gets. No database.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { captureAction, captureEntries, devicePosition, isSeq, isTimestampText, isUuid, jsonObject, newFieldInput, orderIds, recordedAtForLocate } from "@/lib/route-checks";

const OLD_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The old order route: `const { ids } = body`, then this predicate. Throws on a null body, as the route did. */
function oldOrderIds(body: unknown): string[] | null {
  const { ids } = body as { ids?: unknown };
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200 || !ids.every((id) => typeof id === "string" && OLD_UUID.test(id))) return null;
  return ids as string[];
}

/** The old captures route: `body.action`, accepted when it is exactly "confirm" or "discard". Throws on a null body. */
function oldCaptureAction(body: unknown): "confirm" | "discard" | null {
  const { action } = body as { action?: unknown };
  return action === "confirm" || action === "discard" ? action : null;
}

const id = () => randomUUID();
const ids = (n: number) => Array.from({ length: n }, id);

const orderFixtures: [string, unknown][] = [
  ["empty object (ids missing)", {}],
  ["ids empty", { ids: [] }],
  ["one id", { ids: [id()] }],
  ["200 ids", { ids: ids(200) }],
  ["201 ids", { ids: ids(201) }],
  ["uppercase UUID", { ids: [id().toUpperCase()] }],
  ["mixed-case UUIDs", { ids: [id().toUpperCase(), id()] }],
  ["a number among ids", { ids: [id(), 1] }],
  ["a null among ids", { ids: [null] }],
  ["bad UUID", { ids: ["not-a-uuid"] }],
  ["UUID with a trailing newline", { ids: [`${id()}\n`] }],
  ["UUID without dashes", { ids: [id().replace(/-/g, "")] }],
  ["extra keys", { ids: [id()], other: true, order: 3 }],
  ["ids an object", { ids: { 0: id() } }],
  ["ids a string", { ids: id() }],
  ["body an array", [id()]],
  ["body a string", "x"],
  ["body a number", 7],
];

const actionFixtures: [string, unknown][] = [
  ["confirm", { action: "confirm" }],
  ["discard", { action: "discard" }],
  ["Confirm (case)", { action: "Confirm" }],
  ["action a number", { action: 1 }],
  ["action missing", {}],
  ["action null", { action: null }],
  ["unknown action", { action: "delete" }],
  ["confirm with entries and collectionId", { action: "confirm", entries: [{ amount: 3 }], collectionId: id() }],
  ["confirm with a lenient bad entries value", { action: "confirm", entries: "x", collectionId: 5 }],
  ["discard with extra fields", { action: "discard", entries: [], other: true }],
  ["body an array", ["confirm"]],
  ["body a string", "confirm"],
];

describe("order ids: shared contract equals the old inline check", () => {
  for (const [name, body] of orderFixtures) {
    test(name, () => assert.deepEqual(orderIds(body), oldOrderIds(body)));
  }
  test("a valid list is passed through as given", () => {
    const body = { ids: [id().toUpperCase(), id()] };
    assert.deepEqual(orderIds(body), body.ids);
  });
  test("null body: was a 500 (throw), now a 400 (null), the one intended difference", () => {
    assert.throws(() => oldOrderIds(null), TypeError);
    assert.equal(orderIds(null), null);
  });
});

describe("capture action: shared contract equals the old inline check", () => {
  for (const [name, body] of actionFixtures) {
    test(name, () => assert.equal(captureAction(body), oldCaptureAction(body)));
  }
  test("null body: was a 500 (throw), now a 400 (null), the one intended difference", () => {
    assert.throws(() => oldCaptureAction(null), TypeError);
    assert.equal(captureAction(null), null);
  });
  test("locate: a new action, with the device position checked whole", () => {
    const location = { lat: 3.1789, lng: 101.7036, accuracy: 12, label: "Taman Tasik Titiwangsa" };
    assert.equal(captureAction({ action: "locate", location }), "locate");
    assert.deepEqual(devicePosition({ action: "locate", location }), location);
    assert.deepEqual(devicePosition({ location: { lat: 3, lng: 101 } }), { lat: 3, lng: 101 }, "the place's words are optional");
    assert.equal(devicePosition({ location: { lat: 91, lng: 0 } }), null, "out of range");
    assert.equal(devicePosition({ location: { lat: "3", lng: 101 } }), null, "not a number");
    assert.equal(devicePosition({}), null);
  });
});

describe("POST /api/capture recordedAt: the client's recording time for the locate window, clamped", () => {
  const now = Date.parse("2026-10-19T09:00:00Z");
  test("a past time as given: the ISO instant the outbox sends, or a number or digits", () => {
    assert.equal(recordedAtForLocate(now - 2 * 3600_000, now)?.getTime(), now - 2 * 3600_000);
    assert.equal(recordedAtForLocate(String(now - 60_000), now)?.getTime(), now - 60_000);
    assert.equal(recordedAtForLocate("2026-10-19T07:00:00.000Z", now)?.getTime(), now - 2 * 3600_000);
  });
  test("never later than now, never earlier than the outbox keeps an entry", () => {
    assert.equal(recordedAtForLocate(now + 3600_000, now)?.getTime(), now);
    assert.equal(recordedAtForLocate("2026-10-19T10:00:00Z", now)?.getTime(), now);
    assert.equal(recordedAtForLocate(0 + 1e12, now)?.getTime(), now - 15 * 86_400_000);
    assert.equal(recordedAtForLocate("2001-09-09T01:46:40Z", now)?.getTime(), now - 15 * 86_400_000);
  });
  test("anything else is no time", () => {
    for (const v of [undefined, null, "", "yesterday", "12", {}, Number.NaN, "2026-10-19T09:00:00Z".repeat(3)]) assert.equal(recordedAtForLocate(v, now), null);
  });
});

// Values that reach a typed SQL cast. A bad one used to fail the query, and the routes sent the database error (SQL text,
// the caller's tenant id) back as the message; now it is refused first (a 404, or a cursor that starts from the top).
describe("ids and cursor values are checked before a SQL cast", () => {
  test("isUuid: a UUID in either case, nothing else", () => {
    const u = id();
    assert.ok(isUuid(u) && isUuid(u.toUpperCase()));
    for (const bad of ["notauuid", "abc", `${u}\n`, u.replace(/-/g, ""), "", null, undefined, 5, { id: u }]) assert.equal(isUuid(bad), false, String(bad));
  });

  test("isTimestampText: Postgres's own timestamptz text and ISO pass; anything ::timestamptz would refuse does not", () => {
    for (const ok of ["2026-10-19 05:46:38.123456+08", "2026-10-19 05:46:38+05:30", "2026-10-19T05:46:38Z", "2026-10-19 05:46:38", "2024-02-29 00:00:00+00", "2026-10-19 05:46:38-03:30:15"]) {
      assert.ok(isTimestampText(ok), ok);
    }
    for (const bad of ["x", "abc", "2026-02-30 00:00:00+08", "2025-02-29 00:00:00", "2026-13-01 00:00:00", "2026-10-19 24:00:00", "2026-10-19 10:60:00", "2026-10-19 10:00:00+16", "0099-01-01 00:00:00", "2026-10-19", "2026-10-19 10:00:00.1234567", 5, null]) {
      assert.equal(isTimestampText(bad), false, String(bad));
    }
  });

  test("isSeq: an integer in Postgres integer range", () => {
    for (const ok of [0, 1, 22, 2_147_483_647, -1]) assert.ok(isSeq(ok), String(ok));
    for (const bad of [1e12, 2_147_483_648, 1.5, "22", null, NaN]) assert.equal(isSeq(bad), false, String(bad));
  });

  test("newFieldInput: an AddFieldRequest body, or null for one addField would throw on", () => {
    const good = { label: "Location", type: "text", choices: ["a", "b"], unit: "kg", currency: "MYR", description: "" };
    assert.deepEqual(newFieldInput(good), good);
    assert.deepEqual(newFieldInput({ label: "x", type: "text" }), { label: "x", type: "text" });
    for (const bad of [null, "x", [], {}, { label: 5, type: "text" }, { label: "x" }, { label: "x", type: "select", choices: "a,b" }, { label: "x", type: "select", choices: [1, 2] }, { label: "x", type: "number", unit: 123 }, { label: "x", type: "currency", currency: 1 }, { label: "x", type: "text", description: {} }]) {
      assert.equal(newFieldInput(bad), null, JSON.stringify(bad));
    }
  });
});

// A body that is not a JSON object made PATCH /api/apps/[slug] and POST /api/apps/[slug]/views throw (bad JSON, or `"name"
// in null`), and every route that read `(await req.json().catch(() => ({}))).x` threw on a literal `null`: a 500 the web
// and Expo clients retry. Each route reads its body with jsonObject and answers null with a 400 (or reads `?? {}`).
describe("jsonObject: the body when it is a JSON object, else null", () => {
  const req = (body?: string) => new Request("http://localhost/api/x", { method: "POST", body });

  test("an object comes back as it is", async () => {
    assert.deepEqual(await jsonObject(req('{"name":"Money","themed":false}')), { name: "Money", themed: false });
    assert.deepEqual(await jsonObject(req("{}")), {});
  });

  test("no body, bad JSON, null, text, a number or a list is null, never a throw", async () => {
    for (const bad of [undefined, "", "{bad", "not json", "garbage", "null", '"x"', "5", "true", "[]", '["confirm"]']) {
      assert.equal(await jsonObject(req(bad)), null, String(bad));
    }
  });
});

// POST /api/captures/[id] confirm passed `entries` on when it was any list, so `[null]` reached confirmCapture's
// isBlankRecord(null) and threw: a 500 the clients retry, after rateLimit("capture") had already used up an Ingest slot.
describe("captureEntries: a confirm's rows, each an object", () => {
  test("left out or not a list is [] (the server builds the rows)", () => {
    for (const entries of [undefined, null, "x", 5, {}]) assert.deepEqual(captureEntries({ entries }), [], String(entries));
    assert.deepEqual(captureEntries({}), []);
  });

  test("a list of objects comes back as it is, blank rows included", () => {
    assert.deepEqual(captureEntries({ entries: [] }), []);
    assert.deepEqual(captureEntries({ entries: [{}, { amount: 9.5, item: "nasi lemak" }] }), [{}, { amount: 9.5, item: "nasi lemak" }]);
  });

  test("a row that is null, text, a number or a list is refused (null), never passed on", () => {
    for (const entries of [[null], [{ a: 1 }, null], ["row"], [5], [[1]], [true]]) {
      assert.equal(captureEntries({ entries }), null, JSON.stringify(entries));
    }
  });
});
