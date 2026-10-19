import assert from "node:assert/strict";
import { test } from "node:test";

import { bucketLabel } from "../src/records/shape";
import { leaderLabel } from "../src/render/leaderboard";
import type { TemplateComponent } from "../src/templates/spec";
import * as P from "../src/templates/preview-data";
import { previewComponentData } from "../src/templates/preview-overview";
import { sampleRecords } from "../src/templates/sample";
import { seededSpecs } from "./seeded";

const TODAY = "2026-10-15";

/** What each type's view `preview` calls (src/components/renderer/views/<type>.tsx); form draws no data. */
const previewOf = (t: P.PreviewTable, comp: TemplateComponent): unknown =>
  previewComponentData(comp.type, t, comp.config, TODAY);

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

test("the empty bucket reads Not set, distinct from a real Other choice and the rolled-up Other series", () => {
  const spec = {
    collections: [
      {
        key: "spend",
        label: "Spending",
        description: "Money spent.",
        fields: [
          { key: "date", label: "Date", type: "date", description: "Day", options: {} },
          { key: "amount", label: "Amount", type: "currency", description: "Amount", options: { currency: "MYR" } },
          {
            key: "category",
            label: "Category",
            type: "select",
            description: "Category",
            options: { choices: [{ value: "food", label: "Food" }, { value: "other", label: "Other" }] },
          },
          { key: "paid", label: "Paid by", type: "select", description: "How", options: { choices: [{ value: "card", label: "Card" }, { value: "other", label: "Other" }] } },
        ],
      },
    ],
  } as unknown as Parameters<typeof P.previewTables>[0];
  const rows = [
    { date: "2026-10-14", amount: 10, category: "food", paid: "card" },
    { date: "2026-10-14", amount: 20, category: "other", paid: "other" },
    { date: "2026-10-15", amount: 30 },
  ];
  const t = P.previewTables(spec, { spend: rows } as never, TODAY).get("spend")!;
  const pie = P.previewChart(t, { collection: "spend", kind: "pie", x: { field: "category", bucket: "value" }, y: { aggregate: "sum", field: "amount" } }, TODAY);
  const labels = pie.series.map((s) => bucketLabel(s.label));
  assert.ok(labels.includes("Other") && labels.includes("Not set"), labels.join());
  assert.equal(new Set(labels).size, labels.length);
  const grouped = P.previewChart(
    t,
    { collection: "spend", kind: "bar", x: { field: "date", bucket: "day" }, y: { aggregate: "sum", field: "amount" }, series: "paid" },
    TODAY,
  );
  const names = grouped.grouped!.series.map((s) => s.label);
  assert.deepEqual(names, ["Card", "Other", "Not set"]);
  const board = P.previewKanban(t, { collection: "spend", groupField: "category" } as never);
  const columns = board.groups.map((g) => g.label);
  assert.ok(columns.includes("Other") && columns.includes("Not set"), columns.join());
  assert.equal(leaderLabel("(none)"), "Not set");
});
