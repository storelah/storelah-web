import assert from "node:assert/strict";
import { test } from "node:test";

import type { TemplateComponent } from "../src/templates/spec";
import * as P from "../src/templates/preview-data";
import { sampleRecords } from "../src/templates/sample";
import { seededSpecs } from "./seeded";

const TODAY = "2026-10-15";

/** What each type's view `preview` calls (src/components/renderer/views/<type>.tsx); form draws no data. */
function previewOf(t: P.PreviewTable, comp: TemplateComponent): unknown {
  const cfg = comp.config as never;
  switch (comp.type) {
    case "summary_card":
      return P.previewSummary(t, cfg, TODAY);
    case "chart":
      return P.previewChart(t, cfg, TODAY);
    case "funnel":
      return P.previewFunnel(t, cfg, TODAY);
    case "heatmap":
      return P.previewHeatmap(t, cfg, TODAY);
    case "burndown":
      return P.previewBurndown(t, cfg, TODAY);
    case "goal":
      return P.previewGoal(t, cfg, TODAY);
    case "streak":
      return P.previewStreak(t, cfg, TODAY);
    case "leaderboard":
      return P.previewLeaderboard(t, cfg, TODAY);
    case "calendar":
      return P.previewCalendar(t, cfg, TODAY);
    case "upcoming":
      return P.previewUpcoming(t, cfg, TODAY);
    case "kanban":
      return P.previewKanban(t, cfg);
    case "filter_chips":
      return P.previewFilterChips(t, cfg);
    case "table":
      return P.previewTable(t, cfg);
    case "custom":
      return P.previewCustom(t, (comp.config as { queries: never }).queries, TODAY);
    case "form":
      return null;
    default:
      throw new Error(`no preview for ${comp.type}`);
  }
}

test("every seeded template previews every component, deterministically", async () => {
  const seeded = await seededSpecs();
  assert.ok(seeded.length > 0);
  for (const { slug, spec } of seeded) {
    const draw = () => {
      const tables = P.previewTables(spec, sampleRecords(spec, TODAY), TODAY);
      return spec.components.map((comp) => {
        const key = (comp.config as { collection: string }).collection;
        const table = tables.get(key);
        assert.ok(table, `${slug}: ${comp.type} reads unknown collection ${key}`);
        assert.ok(table.entries.length > 0, `${slug}: ${key} has no sample entries`);
        return previewOf(table, comp);
      });
    };
    const first = draw();
    assert.deepEqual(draw(), first, `${slug}: the same spec and day drew differently`);
  }
});

test("previewCollection keeps field order and picks the date field", async () => {
  const [{ spec }] = await seededSpecs();
  const c = spec.collections[0];
  const col = P.previewCollection(c);
  assert.equal(col.id, `preview-${c.key}`);
  assert.deepEqual(
    col.fields.map((f) => f.key),
    c.fields.map((f) => f.key),
  );
  assert.ok(col.dateFieldKey === null || c.fields.some((f) => f.key === col.dateFieldKey));
});
