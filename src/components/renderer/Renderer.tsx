/**
 * The shell's renderer: maps component rows to React components by
 * (type, version). Config was validated (and migrated to the latest version)
 * in getAppBundle; an invalid config renders an error card, never a crash.
 */
import type { AppBundle } from "@/lib/apps";
import type { RecordRow } from "@/lib/db/schema";
import type { CalendarConfig, ChartConfig, FormConfig, SummaryCardConfig, TableConfig } from "@/lib/registry/components";
import { chartSeries, summaryValue } from "@/lib/aggregate";
import { CalendarComponent } from "./CalendarComponent";
import { ChartComponent } from "./ChartComponent";
import { FormComponent } from "./FormComponent";
import { SummaryCard } from "./SummaryCard";
import { TableComponent } from "./TableComponent";

export function Renderer({ bundle, records }: { bundle: AppBundle; records: RecordRow[] }) {
  const byKey = new Map(bundle.collections.map((c) => [c.key, c]));
  const recordsOf = (collectionId: string) => records.filter((r) => r.collectionId === collectionId);

  const cards = bundle.components.filter((c) => c.type === "summary_card");
  // A form whose collection also has a table in this view opens from that table instead of standing alone.
  const tabled = new Set(bundle.components.filter((c) => c.type === "table" && c.valid).map((c) => (c.config as TableConfig).collection));
  const formFor = new Map(
    bundle.components
      .filter((c) => c.type === "form" && c.valid && tabled.has((c.config as FormConfig).collection))
      .map((c) => [(c.config as FormConfig).collection, c]),
  );
  const rest = bundle.components.filter((c) => c.type !== "summary_card" && !(c.type === "form" && formFor.get((c.config as FormConfig).collection) === c));

  const render = (comp: AppBundle["components"][number]) => {
    if (!comp.valid) {
      return (
        <div key={comp.id} className="surface p-5 text-sm text-bad">
          <strong>{comp.title}</strong> could not be rendered: {comp.errors.join("; ")}
        </div>
      );
    }
    const cfg = comp.config as { collection: string };
    const col = byKey.get(cfg.collection);
    if (!col)
      return (
        <div key={comp.id} className="surface p-5 text-sm text-bad">
          Unknown collection {cfg.collection}
        </div>
      );
    const rows = recordsOf(col.id);
    const key = `${comp.type}@${comp.version}`;
    switch (key) {
      case "summary_card@1": {
        const c = comp.config as SummaryCardConfig;
        const dateField = col.fields.find((f) => f.type === "date" || f.type === "datetime");
        const field = c.field ? col.fields.find((f) => f.key === c.field) : undefined;
        return <SummaryCard key={comp.id} title={comp.title} config={c} value={summaryValue(rows, c, dateField)} field={field} />;
      }
      case "form@1":
        return <FormComponent key={comp.id} title={comp.title} config={comp.config as FormConfig} collection={col} />;
      case "table@1": {
        const form = formFor.get(col.key);
        return (
          <TableComponent
            key={comp.id}
            title={comp.title}
            config={comp.config as TableConfig}
            collection={col}
            records={rows}
            addForm={form && ((close) => <FormComponent title={form.title} config={form.config as FormConfig} collection={col} embedded onSaved={close} />)}
          />
        );
      }
      case "chart@1": {
        const c = comp.config as ChartConfig;
        return <ChartComponent key={comp.id} title={comp.title} config={c} series={chartSeries(rows, c, col.fields)} />;
      }
      case "calendar@1":
        return <CalendarComponent key={comp.id} title={comp.title} config={comp.config as CalendarConfig} collection={col} records={rows} />;
      default:
        return (
          <div key={comp.id} className="surface p-5 text-sm text-bad">
            No renderer for {key}
          </div>
        );
    }
  };

  if (bundle.components.length === 0) return <div className="surface-muted px-6 py-10 text-center text-sm text-ink-3">Nothing to show in this view.</div>;
  return (
    <div className="space-y-4">
      {cards.length > 0 && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{cards.map(render)}</div>}
      {rest.length > 0 && <div className="grid gap-4 lg:grid-cols-2">{rest.map(render)}</div>}
    </div>
  );
}
