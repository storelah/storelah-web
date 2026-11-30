/** The Fluent Emoji stickers (src/brand/stickers.ts): every id renders as whole SVG markup, every tone filled in. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  STICKER_IDS,
  STICKER_TONES_DARK,
  STICKERS,
  stickerTones,
  stickerXml,
  type StickerId,
} from "../src/brand/stickers";

test("the board's stickers are all here", () => {
  const want: StickerId[] = [
    "plus",
    "puzzle",
    "briefcase",
    "house",
    "jar",
    "gift",
    "bags",
    "laptop",
    "plant",
    "bell",
    "check",
    "outbox",
    "bulb",
    "inbox",
  ];
  assert.deepEqual([...STICKER_IDS].sort(), [...want].sort());
});

test("every sticker renders whole, with no placeholder or CSS variable left", () => {
  for (const id of STICKER_IDS) {
    for (const xml of [stickerXml(id), stickerXml(id, STICKER_TONES_DARK)]) {
      assert.match(xml, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[\d. ]+" fill="none">/, id);
      assert.ok(xml.endsWith("</svg>"), id);
      assert.doesNotMatch(xml, /\{\d+\}/, `${id}: a tone left unfilled`);
      assert.doesNotMatch(xml, /var\(|undefined/, id);
      for (const m of xml.matchAll(/fill="([^"]*)"/g)) assert.match(m[1], /^(#[0-9a-f]{6}|white|none)$/i, id);
    }
  }
});

test("each numbered tone has a name, and each name is used", () => {
  for (const id of STICKER_IDS) {
    const s = STICKERS[id];
    const used = new Set([...s.body.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1])));
    assert.deepEqual(
      [...used].sort(),
      s.tones.map((_, i) => i),
      id,
    );
  }
});

test("Home's plus is colourless: a white disc and a grey + in the light, a grey disc and a light + in the dark", () => {
  assert.equal(STICKERS.plus.viewBox, "2 2 28 28");
  assert.match(stickerXml("plus"), /<circle cx="16" cy="16" r="13" fill="#ffffff"\/>/);
  assert.equal(stickerXml("plus").match(/fill="#8b8b94"/g)?.length, 2);
  assert.match(stickerXml("plus", STICKER_TONES_DARK), /fill="#3d3d43"/);
  assert.match(stickerXml("plus", STICKER_TONES_DARK), /fill="#b6b6bd"/);
});

test("tones recolour it, by name or in the sticker's own order", () => {
  assert.match(stickerXml("puzzle"), /#000c3e/);
  assert.match(stickerXml("puzzle", { logoDeep: "#123456" }), /#123456/);
  assert.doesNotMatch(stickerXml("puzzle", { logoDeep: "#123456" }), /#000c3e/);
  const [first] = STICKERS.puzzle.tones;
  assert.equal(first, "logoDeep");
  assert.match(stickerXml("puzzle", ["#abcdef"]), /#abcdef/);
  // the rest fall back to the light scheme
  assert.match(stickerXml("puzzle", ["#abcdef"]), /#0432aa/);
});

test("the dark scheme turns the ramps as the board does", () => {
  const dark = stickerTones("dark");
  assert.equal(dark.b1, "#caf0f8");
  assert.equal(dark.s1, "#ffc971");
  assert.equal(dark.logoDeep, "#0432aa");
  assert.equal(stickerTones("light").b1, "#03045e");
});
