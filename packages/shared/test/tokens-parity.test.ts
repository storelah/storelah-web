import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { COLORS, RADII } from "../src/theme/tokens";

// The web's tokens.css is the source of truth: tokens.ts must hold the same values, byte for byte.
const css = readFileSync(new URL("../../../src/app/tokens.css", import.meta.url), "utf8");

function declared(prefix: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of css.matchAll(new RegExp(`--${prefix}-([a-z0-9-]+)\\s*:\\s*([^;]+);`, "g")))
    out.set(m[1], m[2].trim());
  return out;
}

const camel = (name: string) => name.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

test("COLORS equals the --color-* tokens of tokens.css", () => {
  const fromCss = Object.fromEntries([...declared("color")].map(([k, v]) => [camel(k), v]));
  assert.ok(Object.keys(fromCss).length >= 19, "tokens.css should declare the colour tokens");
  assert.deepEqual(fromCss, { ...COLORS });
});

test("RADII equals the --radius-* tokens of tokens.css", () => {
  const fromCss = Object.fromEntries(
    [...declared("radius")].map(([k, v]) => {
      assert.match(v, /^\d+px$/);
      return [k, Number.parseInt(v, 10)];
    }),
  );
  assert.deepEqual(fromCss, { ...RADII });
});
