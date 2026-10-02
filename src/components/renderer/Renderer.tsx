/**
 * The shell's renderer: maps component rows to React components by
 * (type, version). Config was validated (and migrated to the latest version)
 * in getAppBundle; an invalid config renders an error card, never a crash.
 *
 * This is a Server Component. Each data component is its own async component
 * behind its own Suspense boundary and runs its own query (src/lib/records.ts),
 * so the page shell appears at once and every card streams in when its query
 * returns. No component receives rows it does not draw.
 */
import { Suspense, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import type { AppBundle, CollectionWithFields } from "@/lib/apps";
import { localToday } from "@/lib/format";
import { calendarMonth, chartSeries, countRecords, customData, summaryValue, tablePage } from "@/lib/records";
import type { CalendarConfig, ChartConfig, ComponentType, FormConfig, SummaryCardConfig, TableConfig } from "@/lib/registry/components";
import { compileCached, type CodeConfig } from "@/lib/registry/code";
import type { CustomConfig } from "@/lib/registry/custom";
import { activeTheme } from "@/lib/themes";
import { viewTheme, type ViewProps } from "@/lib/view-frame";
import { CalendarComponent } from "./CalendarComponent";
import { CodeView } from "./CodeView";
import { ChartComponent } from "./ChartComponent";
import { CustomComponent } from "./CustomComponent";
import { RemoveComponentButton } from "./RemoveComponentButton";
import { FormComponent } from "./FormComponent";
import { SummaryCard } from "./SummaryCard";
import { TableComponent } from "./TableComponent";

type Comp = AppBundle["components"][number];

function Problem({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return <div className={`surface p-5 text-sm text-bad ${wide ? "lg:col-span-2" : ""}`}>{children}</div>;
}

/** Placeholder with the footprint of the card it stands in for, shown while that card's query runs. */
function Skeleton({ lines = 3, wide }: { lines?: number; wide?: boolean }) {
  return (
    <div className={`surface animate-pulse space-y-3 p-6 ${wide ? "lg:col-span-2" : ""}`} aria-hidden>
      <div className="h-3 w-28 rounded-full bg-surface-2" />
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="h-3 rounded-full bg-surface" style={{ width: `${90 - i * 14}%` }} />
      ))}
    </div>
  );
}

/** Runs one component's query; a failed query becomes an error card for that component only. */
async function load<T>(title: string, query: () => Promise<T>, render: (data: T) => ReactNode, wide?: boolean) {
  let data: T;
  try {
    data = await query();
  } catch (e) {
    unstable_rethrow(e);
    console.error(e);
    return (
      <Problem wide={wide}>
        <strong>{title}</strong> could not be loaded.
      </Problem>
    );
  }
  return render(data);
}

type DataProps<C> = { tenantId: string; col: CollectionWithFields; comp: Comp; config: C };

function SummaryCardData({ tenantId, col, comp, config }: DataProps<SummaryCardConfig>) {
  const field = config.field ? col.fields.find((f) => f.key === config.field) : undefined;
  return load(
    comp.title,
    () => summaryValue(tenantId, col, config),
    (value) => <SummaryCard title={comp.title} config={config} value={value} field={field} />,
  );
}

function ChartData({ tenantId, col, comp, config, colors }: DataProps<ChartConfig> & { colors?: string[] }) {
  return load(
    comp.title,
    () => chartSeries(tenantId, col, config),
    (series) => <ChartComponent title={comp.title} config={config} series={series} colors={colors} />,
  );
}

function CalendarData({ tenantId, col, comp, config }: DataProps<CalendarConfig>) {
  const today = localToday();
  const titleField = col.fields.find((f) => f.key === config.titleField);
  return load(
    comp.title,
    () => calendarMonth(tenantId, col, config, today.slice(0, 7)),
    (days) => <CalendarComponent title={comp.title} today={today} days={days} titleField={titleField} />,
  );
}

function TableData({ tenantId, col, comp, config, addForm }: DataProps<TableConfig> & { addForm?: { title: string; config: FormConfig } }) {
  return load(
    comp.title,
    () => Promise.all([tablePage(tenantId, col, config), countRecords(tenantId, col.id)]),
    ([page, total]) => <TableComponent componentId={comp.id} title={comp.title} config={config} collection={col} initial={page} total={total} addForm={addForm} />,
    true,
  );
}

function CustomData({ tenantId, col, comp, config, colors }: DataProps<CustomConfig> & { colors?: string[] }) {
  return load(
    comp.title,
    () => customData(tenantId, col, config.queries),
    (data) => <CustomComponent title={comp.title} actions={<RemoveComponentButton id={comp.id} title={comp.title} />} config={config} collection={col} data={data} colors={colors} />,
    config.wide,
  );
}

function CodeData({ tenantId, col, comp, config, theme }: DataProps<CodeConfig> & { theme: ViewProps["theme"] }) {
  const compiled = compileCached(config.source);
  if (!compiled.ok) {
    return (
      <Problem wide={config.wide}>
        <strong>{comp.title}</strong> could not be compiled: {compiled.errors.join("; ")}
      </Problem>
    );
  }
  return load(
    comp.title,
    () => customData(tenantId, col, config.queries),
    (data) => (
      <CodeView
        title={comp.title}
        actions={<RemoveComponentButton id={comp.id} title={comp.title} />}
        js={compiled.js}
        data={data}
        fields={col.fields}
        theme={theme}
        today={localToday()}
        example={false}
        wide={config.wide}
      />
    ),
    config.wide,
  );
}

export function Renderer({ tenantId, bundle, types }: { tenantId: string; bundle: AppBundle; types: ComponentType[] }) {
  const components = bundle.components.filter((c) => (types as string[]).includes(c.type));
  // Charts are drawn on a canvas, so they cannot read the CSS tokens: hand them the palette's series colours.
  const theme = activeTheme(bundle.app);
  const colors = theme?.chart;
  const byKey = new Map(bundle.collections.map((c) => [c.key, c]));

  const cards = components.filter((c) => c.type === "summary_card");
  // A form whose collection also has a table in this view opens from that table instead of standing alone.
  const tabled = new Set(components.filter((c) => c.type === "table" && c.valid).map((c) => (c.config as TableConfig).collection));
  const formFor = new Map(
    components.filter((c) => c.type === "form" && c.valid && tabled.has((c.config as FormConfig).collection)).map((c) => [(c.config as FormConfig).collection, c]),
  );
  const rest = components.filter((c) => c.type !== "summary_card" && !(c.type === "form" && formFor.get((c.config as FormConfig).collection) === c));

  const render = (comp: Comp) => {
    if (!comp.valid) {
      return (
        <Problem key={comp.id}>
          <strong>{comp.title}</strong> could not be rendered: {comp.errors.join("; ")}
        </Problem>
      );
    }
    const cfg = comp.config as { collection: string };
    const col = byKey.get(cfg.collection);
    if (!col) return <Problem key={comp.id}>Unknown collection {cfg.collection}</Problem>;
    const data = { tenantId, col, comp };
    const key = `${comp.type}@${comp.version}`;
    switch (key) {
      case "summary_card@1":
        return (
          <Suspense key={comp.id} fallback={<Skeleton lines={1} />}>
            <SummaryCardData {...data} config={comp.config as SummaryCardConfig} />
          </Suspense>
        );
      case "form@1":
        return <FormComponent key={comp.id} title={comp.title} config={comp.config as FormConfig} collection={col} />;
      case "table@1": {
        const form = formFor.get(col.key);
        return (
          <Suspense key={comp.id} fallback={<Skeleton lines={5} wide />}>
            <TableData {...data} config={comp.config as TableConfig} addForm={form && { title: form.title, config: form.config as FormConfig }} />
          </Suspense>
        );
      }
      case "chart@1":
        return (
          <Suspense key={comp.id} fallback={<Skeleton lines={4} />}>
            <ChartData {...data} config={comp.config as ChartConfig} colors={colors} />
          </Suspense>
        );
      case "calendar@1":
        return (
          <Suspense key={comp.id} fallback={<Skeleton lines={4} />}>
            <CalendarData {...data} config={comp.config as CalendarConfig} />
          </Suspense>
        );
      case "custom@1": {
        const config = comp.config as CustomConfig;
        return (
          <Suspense key={comp.id} fallback={<Skeleton lines={4} wide={config.wide} />}>
            <CustomData {...data} config={config} colors={colors} />
          </Suspense>
        );
      }
      case "code@1": {
        const config = comp.config as CodeConfig;
        return (
          <Suspense key={comp.id} fallback={<Skeleton lines={4} wide={config.wide} />}>
            <CodeData {...data} config={config} theme={viewTheme(theme)} />
          </Suspense>
        );
      }
      default:
        return <Problem key={comp.id}>No renderer for {key}</Problem>;
    }
  };

  if (components.length === 0) return <div className="surface-muted px-6 py-10 text-center text-sm text-ink-3">Nothing to show in this view.</div>;
  return (
    <div className="space-y-4">
      {cards.length > 0 && <div className="grid grid-cols-1 gap-4 *:min-w-0 sm:grid-cols-2 lg:grid-cols-3">{cards.map(render)}</div>}
      {/* grid-cols-1 is minmax(0, 1fr): a wide table scrolls inside its own box instead of stretching the page. */}
      {rest.length > 0 && <div className="grid grid-cols-1 gap-4 *:min-w-0 max-sm:gap-8 lg:grid-cols-2">{rest.map(render)}</div>}
    </div>
  );
}
