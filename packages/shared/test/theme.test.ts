import assert from "node:assert/strict";
import { test } from "node:test";

import { APP_COLORS } from "../src/domain/enums";
import {
  APP_THEMES,
  activeTheme,
  contrast,
  readableOn,
  resolveThemeTokens,
  themeVarEntries,
} from "../src/theme/palettes";

const LIGHT_TRACK = "rgb(255 255 255 / 0.9)";
const vars = (accent: string, hover: string): [string, string][] => [
  ["--color-accent", accent],
  ["--color-accent-hover", hover],
  ["--color-accent-ink", "#ffffff"],
  ["--color-track", accent],
  ["--color-track-ink", LIGHT_TRACK],
  ["--color-track-ink-hover", "#ffffff"],
  ["--color-data", accent],
  ["--color-data-ink", "#ffffff"],
];

// Captured from src/lib/themes.ts `themeVars` before the move to @storelah/shared.
const SNAPSHOT: Record<string, [string, string][]> = {
  red: vars("#b91c1c", "#991b1b"),
  yellow: vars("#a8480a", "#8c3a0a"),
  green: vars("#047857", "#065f46"),
  blue: vars("#0369a1", "#075985"),
  purple: vars("#6d28d9", "#5b21b6"),
};

for (const color of APP_COLORS) {
  test(`themeVars snapshot: ${color}`, () => {
    assert.deepEqual(themeVarEntries(resolveThemeTokens(APP_THEMES[color])), SNAPSHOT[color]);
  });
}

test("readableOn gives at least 4.5:1 on every palette's accent and hover", () => {
  for (const color of APP_COLORS) {
    for (const fill of [APP_THEMES[color].accent, APP_THEMES[color].accentHover]) {
      const { ink } = readableOn(fill);
      assert.ok(contrast(ink, fill) >= 4.5, `${color} ${fill}: ${contrast(ink, fill).toFixed(2)}:1`);
    }
  }
});

test("readableOn falls back to dark ink on a light fill", () => {
  assert.deepEqual(readableOn("#fde68a"), { ink: "#0a0a0a", dark: false });
  assert.equal(resolveThemeTokens({ ...APP_THEMES.yellow, accent: "#fde68a" }).trackInk, "rgb(10 10 10 / 0.8)");
});

test("resolveThemeTokens(null) returns the tokens.css defaults", () => {
  assert.deepEqual(resolveThemeTokens(null), {
    accent: "#0a0a0a",
    accentHover: "#52525b",
    accentInk: "#ffffff",
    track: "#f6f6f7",
    trackInk: "#52525b",
    trackInkHover: "#0a0a0a",
    data: "#2563eb",
    dataInk: "#ffffff",
  });
});

test("activeTheme needs a colour and the themed switch", () => {
  assert.equal(activeTheme({ color: "red", themed: true }), APP_THEMES.red);
  assert.equal(activeTheme({ color: "red", themed: false }), null);
  assert.equal(activeTheme({ color: null, themed: true }), null);
});
