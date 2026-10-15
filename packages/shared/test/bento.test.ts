import assert from "node:assert/strict";
import { test } from "node:test";

import { arrangeOverview, bentoPlace, bentoPlan, tileOf, withChipsFirst, type TileSize } from "../src/layout/bento";

// Snapshots of the outputs before the move to the shared package: a pair of smalls, a medium, a large, then singles.
const SIZES: TileSize[] = ["s", "s", "m", "l", "s", "m", "s"];
const ROWS = [2, 3, 4, 5, 2, 3, 1];
const ONE_LANE_ITEMS = [{ tiles: [0, 1], lanes: 1 }, { tiles: [2], lanes: 1 }, { tiles: [3], lanes: 1 }, { tiles: [4], lanes: 1 }, { tiles: [5], lanes: 1 }, { tiles: [6], lanes: 1 }];
const col = (c: number, span: number, row: number, rows: number) => ({ col: c, span, row, rows });

test("bento plan and placement at 1 column", () => {
  const plan = bentoPlan(SIZES, 1);
  assert.deepEqual(plan, { items: ONE_LANE_ITEMS, spans: [0.5, 0.5, 1, 1, 1, 1, 1], lanes: 1, width: 1 });
  assert.deepEqual(bentoPlace(plan, ROWS), [col(0, 0.5, 0, 3), col(0.5, 0.5, 0, 3), col(0, 1, 3, 4), col(0, 1, 7, 5), col(0, 1, 12, 2), col(0, 1, 14, 3), col(0, 1, 17, 1)]);
});

test("bento plan and placement at 2 columns (a phone: one lane)", () => {
  const plan = bentoPlan(SIZES, 2);
  assert.deepEqual(plan, { items: ONE_LANE_ITEMS, spans: [1, 1, 2, 2, 2, 2, 2], lanes: 1, width: 2 });
  assert.deepEqual(bentoPlace(plan, ROWS), [col(0, 1, 0, 3), col(1, 1, 0, 3), col(0, 2, 3, 4), col(0, 2, 7, 5), col(0, 2, 12, 2), col(0, 2, 14, 3), col(0, 2, 17, 1)]);
});

test("bento plan and placement at 4 columns (two lanes, balanced, no holes)", () => {
  const plan = bentoPlan(SIZES, 4);
  assert.deepEqual(plan, {
    items: [{ tiles: [0, 1], lanes: 1 }, { tiles: [2], lanes: 1 }, { tiles: [3], lanes: 2 }, { tiles: [4], lanes: 1 }, { tiles: [5], lanes: 1 }, { tiles: [6], lanes: 1 }],
    spans: [1, 1, 2, 4, 2, 2, 2],
    lanes: 2,
    width: 2,
  });
  assert.deepEqual(bentoPlace(plan, ROWS), [col(0, 1, 0, 4), col(1, 1, 0, 4), col(2, 2, 0, 4), col(0, 4, 4, 5), col(0, 2, 9, 2), col(2, 2, 9, 3), col(0, 2, 11, 1)]);
});

test("a lone item before a large tile widens over the empty lane", () => {
  const plan = bentoPlan(["m", "l", "s"], 4);
  assert.deepEqual(plan.spans, [4, 4, 4]);
  assert.deepEqual(bentoPlan([], 4), { items: [], spans: [], lanes: 2, width: 2 });
});

test("tiles, filter chips first, and forms folded into their table", () => {
  assert.deepEqual(tileOf({ type: "chart", config: {}, valid: false }), { size: "m" });
  const table = { type: "table", config: { collection: "orders" } };
  const form = { type: "form", config: { collection: "orders" } };
  const chips = { type: "filter_chips", config: { collection: "orders" } };
  const other = { type: "summary_card", config: { collection: "people" } };
  assert.deepEqual(withChipsFirst([other, table, chips]), [other, chips, table]);
  const { shown, formFor } = arrangeOverview([other, table, form, chips]);
  assert.deepEqual(shown, [other, chips, table]);
  assert.equal(formFor.get("orders"), form);
});
