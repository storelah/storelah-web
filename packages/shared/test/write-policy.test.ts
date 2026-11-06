/** Who may write what (records/write-policy.ts): section 5's table, one cell at a time. */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APP_ROW_REASON,
  decide,
  LOCKED_TABLE_REASON,
  originOf,
  storesNegatives,
  type RowOrigin,
  type WriteActor,
  type WriteOp,
} from "../src/records/write-policy";
import type { WritePolicy } from "../src/domain/enums";

const ACTORS: WriteActor[] = ["speech", "person", "claude", "app"];
const OPS: WriteOp[] = ["insert", "edit", "delete", "moveTable", "moveDate"];

/** What each actor may do. Anything not listed is refused. */
const ALLOWED: Record<WriteActor, Record<"typed" | "appRow" | "locked", WriteOp[]>> = {
  speech: { typed: ["insert", "edit", "delete", "moveTable"], appRow: [], locked: [] },
  person: { typed: ["insert", "edit", "delete", "moveTable"], appRow: ["moveDate"], locked: [] },
  claude: { typed: ["insert", "edit", "delete", "moveTable"], appRow: ["moveDate"], locked: [] },
  app: { typed: ["insert"], appRow: ["insert", "moveDate"], locked: OPS },
};

const CELLS: { cell: "typed" | "appRow" | "locked"; policy: WritePolicy; origins: RowOrigin[] }[] = [
  { cell: "typed", policy: "open", origins: ["person"] },
  { cell: "appRow", policy: "open", origins: ["app"] },
  { cell: "locked", policy: "locked", origins: ["person", "app"] },
];

for (const { cell, policy, origins } of CELLS) {
  for (const origin of origins) {
    for (const actor of ACTORS) {
      for (const op of OPS) {
        const allowed = ALLOWED[actor][cell].includes(op);
        test(`${actor} ${allowed ? "may" : "may not"} ${op} a ${origin} row in a ${policy} table`, () => {
          const d = decide({ policy, origin, actor, op });
          assert.equal(d.ok, allowed);
          if (d.ok) assert.equal(d.signed, actor !== "speech");
          else assert.ok(d.reason.length > 0);
        });
      }
    }
  }
}

test("a refusal says the way forward where there is one", () => {
  assert.deepEqual(decide({ policy: "locked", origin: "person", actor: "person", op: "edit" }), {
    ok: false,
    reason: LOCKED_TABLE_REASON,
  });
  assert.deepEqual(decide({ policy: "open", origin: "app", actor: "claude", op: "delete" }), {
    ok: false,
    reason: APP_ROW_REASON,
  });
});

test("only the source 'app' makes an app row", () => {
  assert.equal(originOf("app"), "app");
  for (const source of ["form", "voice", "text", "mcp", "App", ""]) assert.equal(originOf(source), "person");
});

test("everyone but speech may store a negative", () => {
  for (const actor of ["person", "claude", "app"] as const) assert.equal(storesNegatives(actor), true, actor);
  assert.equal(storesNegatives("speech"), false);
});
