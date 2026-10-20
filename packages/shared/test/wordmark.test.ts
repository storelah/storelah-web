import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { WORDMARK_RATIO, WORDMARK_SVG } from "../src/brand/wordmark";

test("the wordmark is the web's file, byte for byte", () => {
  const file = readFileSync(new URL("../../../public/brand/storelah-wordmark.svg", import.meta.url), "utf8");
  assert.equal(WORDMARK_SVG, file);
});

test("the wordmark keeps the art's proportions", () => {
  const box = /viewBox="([^"]+)"/.exec(WORDMARK_SVG);
  assert.ok(box);
  const [, , w, h] = box[1].split(" ").map(Number);
  assert.ok(Math.abs(w / h - WORDMARK_RATIO) < 0.05, `${w / h} vs ${WORDMARK_RATIO}`);
});
