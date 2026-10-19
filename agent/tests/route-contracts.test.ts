/**
 * The body checks the routes now take from the shared contracts (src/lib/route-checks.ts) against the inline checks
 * they replaced, copied here as references: PUT /api/apps/[slug]/components/order (`ids`) and POST /api/captures/[id]
 * (`action`). Every fixture must get the same answer. The one intended difference: a JSON `null` body made the old
 * code throw (500); it now gets the 400 every other bad body gets. No database.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { captureAction, devicePosition, orderIds, recordedAtOf } from "@/lib/route-checks";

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

describe("POST /api/capture recordedAt: the client's recording time, clamped", () => {
  const now = Date.parse("2026-10-19T09:00:00Z");
  test("a past time as given, a number or digits", () => {
    assert.equal(recordedAtOf(now - 2 * 3600_000, now)?.getTime(), now - 2 * 3600_000);
    assert.equal(recordedAtOf(String(now - 60_000), now)?.getTime(), now - 60_000);
  });
  test("never later than now, never earlier than the outbox keeps an entry", () => {
    assert.equal(recordedAtOf(now + 3600_000, now)?.getTime(), now);
    assert.equal(recordedAtOf(0 + 1e12, now)?.getTime(), now - 15 * 86_400_000);
  });
  test("anything else is no time", () => {
    for (const v of [undefined, null, "", "yesterday", "12", {}, Number.NaN, "2026-10-19T09:00:00Z"]) assert.equal(recordedAtOf(v, now), null);
  });
});
