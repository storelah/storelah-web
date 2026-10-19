import assert from "node:assert/strict";
import { test } from "node:test";

import { CHART_SCHEME, DEFAULT_SERIES, ON_COLOR_SERIES, REFERENCE_LINE, chartInk, heatShades, mixHex, seriesColors } from "../src/theme/chart";
import { DEFAULT_DATA_THEME } from "../src/theme/palettes";

test("seriesColors: on colour always white; otherwise the app's, or the default blue", () => {
  assert.deepEqual(DEFAULT_SERIES, [...DEFAULT_DATA_THEME.chart]);
  assert.deepEqual(DEFAULT_SERIES, ["#2563eb", "#3b82f6", "#60a5fa", "#93c5fd", "#bfdbfe", "#1e3a8a"]);
  assert.equal(seriesColors(["#ff0000"], true), ON_COLOR_SERIES);
  assert.equal(seriesColors(undefined, true)[0], "rgba(255,255,255,0.95)");
  assert.deepEqual(seriesColors(["#ff0000"]), ["#ff0000"]);
  assert.equal(seriesColors([]), DEFAULT_SERIES);
  assert.equal(seriesColors(), DEFAULT_SERIES);
});

test("chart schemes and heat shades keep their literal colours", () => {
  assert.equal(chartInk(), CHART_SCHEME.light);
  assert.equal(chartInk(true), CHART_SCHEME.onColor);
  assert.equal(CHART_SCHEME.light.empty, "#f6f6f7");
  assert.equal(CHART_SCHEME.onColor.guide, "rgba(255,255,255,0.18)");
  assert.deepEqual(heatShades("#2563eb"), ["#c8d6f4", "#98b4f2", "#648fef", "#2563eb"]);
  assert.deepEqual(heatShades("red"), ["red", "red", "red", "red"]);
  assert.ok(heatShades("#2563eb", true).every((c) => c.startsWith("rgba(255,255,255,")));
});

test("mixHex: keeps a share of the first colour, leaves other notations alone", () => {
  assert.equal(mixHex("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(mixHex("#2563eb", "#ffffff", 1), "#2563eb");
  assert.equal(mixHex("#2563eb", "#ffffff", 0), "#ffffff");
  assert.equal(mixHex("red", "#ffffff", 0.5), "red");
  assert.equal(mixHex("#2563eb", "white", 0.5), "#2563eb");
});

test("reference lines: a light neutral, thinner than the data line, dashed", () => {
  assert.equal(CHART_SCHEME.light.reference, "#b8bcc6");
  assert.equal(CHART_SCHEME.onColor.reference, "rgba(255,255,255,0.45)");
  assert.ok(REFERENCE_LINE.width >= 1 && REFERENCE_LINE.width <= 1.25);
  assert.deepEqual(REFERENCE_LINE.dash, [5, 5]);
});
