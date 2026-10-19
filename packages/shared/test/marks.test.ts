import assert from "node:assert/strict";
import { test } from "node:test";

import { AVATAR_GLYPH_TRANSFORM, BADGE_PATH, MARK_VIEWBOX } from "../src/brand/marks";

const points = (d: string) =>
  [...d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);

test("the badge is a closed outline inside the view box, scalloped around its centre", () => {
  assert.equal(MARK_VIEWBOX, "0 0 24 24");
  assert.match(BADGE_PATH, /^M.*Z$/);
  const radii = points(BADGE_PATH).map(([x, y]) => Math.hypot(x - 12, y - 12));
  assert.ok(Math.max(...radii) < 12, "inside the box");
  assert.ok(Math.max(...radii) - Math.min(...radii) > 1, "scalloped, not a plain circle");
});

test("the avatar's s is centred in the circle at half its height", () => {
  const m = /^translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)$/.exec(AVATAR_GLYPH_TRANSFORM);
  assert.ok(m, AVATAR_GLYPH_TRANSFORM);
  const [tx, ty, k] = m.slice(1).map(Number);
  // The glyph's ink box is x 80–991, y -1110–29 in font units.
  assert.ok(Math.abs(tx + 535.5 * k - 12) < 0.01);
  assert.ok(Math.abs(ty - 540.5 * k - 12) < 0.01);
  assert.ok(Math.abs(1139 * k - 12) < 0.01);
});
