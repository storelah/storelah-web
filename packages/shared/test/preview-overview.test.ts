import assert from "node:assert/strict";
import { test } from "node:test";

import { OVERVIEW_TYPES } from "../src/registry/components";
import { adoptedLabel, TEMPLATE_CATEGORY_LABELS } from "../src/templates/gallery";
import * as P from "../src/templates/preview-data";
import { previewComponentData, previewOverview, THUMB_CARDS, wireCollection } from "../src/templates/preview-overview";
import { sampleRecords } from "../src/templates/sample";
import type { TemplateSpec } from "../src/templates/spec";
import { seededSpecs } from "./seeded";

const TODAY = "2026-10-15";

test("every seeded template's Overview previews without a problem card", async () => {
  for (const { slug, spec } of await seededSpecs()) {
    const cards = previewOverview(spec, TODAY);
    assert.ok(cards.length > 0, `${slug}: no Overview cards`);
    assert.equal(new Set(cards.map((c) => c.comp.id)).size, cards.length, `${slug}: card ids repeat`);
    for (const card of cards) {
      assert.ok(
        (OVERVIEW_TYPES as string[]).includes(card.comp.type),
        `${slug}: ${card.comp.type} is not an Overview type`,
      );
      assert.ok(card.result.ok, `${slug}: ${card.comp.title}: ${card.result.ok ? "" : card.result.error}`);
      assert.ok(card.col, `${slug}: ${card.comp.title} has no table`);
    }
    assert.deepEqual(previewOverview(spec, TODAY), cards, `${slug}: the same spec and day drew differently`);
  }
});

test("a thumb is the top of the page: at most THUMB_CARDS cards and no filter chips", async () => {
  for (const { slug, spec } of await seededSpecs()) {
    const full = previewOverview(spec, TODAY).filter((c) => c.comp.type !== "filter_chips");
    const thumb = previewOverview(spec, TODAY, { thumb: true });
    assert.ok(thumb.length <= THUMB_CARDS, slug);
    assert.deepEqual(
      thumb.map((c) => c.comp.id),
      full.slice(0, THUMB_CARDS).map((c) => c.comp.id),
      slug,
    );
  }
});

test("a card carries exactly what previewComponentData computes for its type", async () => {
  const [{ spec }] = await seededSpecs();
  const tables = P.previewTables(spec, sampleRecords(spec, TODAY), TODAY);
  for (const card of previewOverview(spec, TODAY)) {
    const table = tables.get(card.col!.key)!;
    assert.ok(card.result.ok);
    assert.deepEqual(card.result.data, previewComponentData(card.comp.type, table, card.comp.config, TODAY, tables));
  }
});

test("an Overview is memoised by key, variant and day, and a client's collection is wire-shaped", async () => {
  const [{ spec }] = await seededSpecs();
  const first = previewOverview(spec, TODAY, { memoKey: "k@1" });
  assert.equal(previewOverview(spec, TODAY, { memoKey: "k@1" }), first);
  assert.deepEqual(first, previewOverview(spec, TODAY));
  assert.notEqual(previewOverview(spec, TODAY, { memoKey: "k@1", thumb: true }), first);
  assert.notEqual(
    previewOverview(spec, "2026-10-16", { memoKey: "k@1" }),
    previewOverview(spec, TODAY, { memoKey: "k@1" }),
  );
  assert.equal(typeof wireCollection(first[0].col!).createdAt, "string");
});

test("a card on an unknown table says so and the rest still draw", async () => {
  const [{ spec }] = await seededSpecs();
  const first = previewOverview(spec, TODAY)[0];
  const broken: TemplateSpec = {
    ...spec,
    components: [
      { type: "summary_card", version: 1, title: "Lost", config: { collection: "nowhere" } },
      ...spec.components,
    ],
  };
  const cards = previewOverview(broken, TODAY);
  assert.deepEqual(cards[0].result, { ok: false, error: "Unknown table in Lost" });
  assert.equal(cards[0].col, undefined);
  assert.ok(cards.some((c) => c.comp.title === first.comp.title && c.result.ok));
});

test("a card whose data cannot be computed says so, is logged, and the rest still draw", async (t) => {
  const [{ spec }] = await seededSpecs();
  const logged = t.mock.method(console, "error", () => {});
  // A chart with no axes: its preview throws.
  const broken: TemplateSpec = {
    ...spec,
    components: [
      { type: "chart", version: 1, title: "Broken", config: { collection: spec.collections[0].key } },
      ...spec.components,
    ],
  };
  const cards = previewOverview(broken, TODAY);
  const bad = cards.find((c) => c.comp.title === "Broken");
  assert.deepEqual(bad?.result, { ok: false, error: "Broken could not be previewed." });
  assert.equal(logged.mock.callCount(), 1);
  assert.ok(cards.filter((c) => c !== bad).every((c) => c.result.ok));
});

test("adoption line and category labels", () => {
  assert.equal(adoptedLabel(0), "New");
  assert.equal(adoptedLabel(1), "Adopted once");
  assert.equal(adoptedLabel(1200), "Adopted 1,200 times");
  assert.equal(TEMPLATE_CATEGORY_LABELS.health, "Health & fitness");
});
