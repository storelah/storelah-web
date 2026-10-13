/**
 * A voice save that answers a held capture (agent/db/write.ts writeRecord): when the guarded update finds the capture
 * already saved or discarded on the web, the save must stop rather than write a second capture and record.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

// write.ts imports the database client, which reads DATABASE_URL when loaded; nothing here connects. Loaded after it is set.
process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused";
const { heldSettle } = await import("../db/write");

test("heldSettle: the held capture flipped is the save", () => {
  assert.equal(heldSettle(1, null), "confirmed");
});

test("heldSettle: a held capture saved or discarded elsewhere stops the save", () => {
  assert.equal(heldSettle(0, "confirmed"), "settled-elsewhere");
  assert.equal(heldSettle(0, "discarded"), "settled-elsewhere");
  assert.equal(heldSettle(0, "saved"), "settled-elsewhere");
});

test("heldSettle: no held row yet (its audit row has not landed) lets the save write its own capture", () => {
  assert.equal(heldSettle(0, null), "insert");
});
