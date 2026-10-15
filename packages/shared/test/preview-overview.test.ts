import assert from "node:assert/strict";
import { test } from "node:test";

import { OVERVIEW_TYPES } from "../src/registry/components";
import { adoptedLabel, TEMPLATE_CATEGORY_LABELS } from "../src/templates/gallery";
import * as P from "../src/templates/preview-data";
import { previewComponentData, previewOverview, THUMB_CARDS } from "../src/templates/preview-overview";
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
      assert.equal(typeof card.col?.createdAt, "string", `${slug}: the collection is not wire-shaped`);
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

test("a card carries exactly what its view's preview computes", async () => {
  const [{ spec }] = await seededSpecs();
  const tables = P.previewTables(spec, sampleRecords(spec, TODAY), TODAY);
  for (const card of previewOverview(spec, TODAY)) {
    const table = tables.get(card.col!.key)!;
    assert.ok(card.result.ok);
    assert.deepEqual(card.result.data, previewComponentData(card.comp.type, table, card.comp.config, TODAY));
  }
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

test("adoption line and category labels", () => {
  assert.equal(adoptedLabel(0), "New");
  assert.equal(adoptedLabel(1), "Adopted once");
  assert.equal(adoptedLabel(1200), "Adopted 1,200 times");
  assert.equal(TEMPLATE_CATEGORY_LABELS.health, "Health & fitness");
});
