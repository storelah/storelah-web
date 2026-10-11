/**
 * The shell's renderer: maps component rows to React components by
 * (type, version). Config was validated (and migrated to the latest version)
 * in getAppBundle; an invalid config renders an error card, never a crash.
 *
 * This is a Server Component. Each data component is its own async component
 * behind its own Suspense boundary and runs its own query (src/lib/records.ts),
 * so the page shell appears at once and every card streams in when its query
 * returns. No component receives rows it does not draw.
 *
 * Page filters (`filters`, the chips' `?f=`, src/lib/page-filters.ts) reach every data component as `filters`,
 * already narrowed to its own collection; each loader ANDs them in (records.ts `pageWhere`). They are part of the
 * card's Suspense key, so a card re-streams when the filters on its collection change.
 */
import { Suspense, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import type { AppBundle, CollectionWithFields } from "@/lib/apps";
import { localToday } from "@/lib/format";
import { filtersFor, pageFilterKey, pageFilterParams, PAGE_FILTER_PARAM, type PageFilter } from "@/lib/page-filters";
import { calendarMonth, countRecords, customData, tablePage } from "@/lib/records";
import type { CalendarConfig, ChartConfig, ComponentType, FormConfig, SummaryCardConfig, TableConfig } from "@/lib/registry/components";
import type { BurndownConfig, FunnelConfig, HeatmapConfig } from "@/lib/registry/charts";
import type { CustomConfig } from "@/lib/registry/custom";
import type { FilterChipsConfig, KanbanConfig, UpcomingConfig } from "@/lib/registry/lists";
import type { GoalConfig, LeaderboardConfig, StreakConfig } from "@/lib/registry/metrics";
import { activeTheme } from "@/lib/themes";
import { CalendarComponent } from "./CalendarComponent";
import { ComponentMenu } from "./ComponentMenu";
import { Fit } from "./Fit";
import { BurndownData, FunnelData, HeatmapData, SeriesChartData } from "./ChartsData";
import { CustomComponent } from "./CustomComponent";
import { RemoveComponentButton } from "./RemoveComponentButton";
import { SortableBento, type BentoTile } from "./SortableBento";
import { arrangeOverview, KIND, tileOf } from "./bento";
import { FormComponent } from "./FormComponent";
import { FilterChipsData, KanbanData, UpcomingData } from "./ListsData";
import { GoalData, LeaderboardData, StreakData, SummaryCardCompareData } from "./MetricsData";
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

/**
 * Runs one component's query; a failed query becomes an error card for that component only. Shared by the data
 * components here and in ChartsData / MetricsData / ListsData.
 */
export async function load<T>(title: string, query: () => Promise<T>, render: (data: T) => ReactNode, wide?: boolean) {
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

/** What every data component receives. `filters`: the page filters on this component's collection only. */
export type DataProps<C> = { tenantId: string; col: CollectionWithFields; comp: Comp; config: C; filters: PageFilter[] };

function CalendarData({ tenantId, col, comp, config, filters, colors }: DataProps<CalendarConfig> & { colors?: string[] }) {
  const today = localToday();
  const titleField = col.fields.find((f) => f.key === config.titleField);
  const heatField = config.heat?.field ? col.fields.find((f) => f.key === config.heat!.field) : undefined;
  return load(
    comp.title,
    () => calendarMonth(tenantId, col, config, today.slice(0, 7), filters),
    (days) => <CalendarComponent title={comp.title} today={today} days={days} titleField={titleField} config={config} heatField={heatField} colors={colors} />,
  );
}

function TableData({ tenantId, col, comp, config, filters, addForm }: DataProps<TableConfig> & { addForm?: { title: string; config: FormConfig } }) {
  // Later pages come from the rows endpoint, which applies the same filters when they ride along in its URL.
  const query = new URLSearchParams(pageFilterParams(filters).map((v) => [PAGE_FILTER_PARAM, v])).toString();
  const rowsUrl = query ? `/api/components/${comp.id}/rows?${query}` : undefined;
  return load(
    comp.title,
    () => Promise.all([tablePage(tenantId, col, config, null, filters), countRecords(tenantId, col.id, filters)]),
    ([page, total]) => (
      <TableComponent componentId={comp.id} rowsUrl={rowsUrl} title={comp.title} config={config} collection={col} initial={page} total={total} addForm={addForm} />
    ),
    true,
  );
}

function CustomData({ tenantId, col, comp, config, filters, colors }: DataProps<CustomConfig> & { colors?: string[] }) {
  return load(
    comp.title,
    () => customData(tenantId, col, config.queries, filters),
    (data) => <CustomComponent title={comp.title} actions={<RemoveComponentButton id={comp.id} title={comp.title} />} config={config} collection={col} data={data} colors={colors} />,
    config.wide,
  );
}

export function Renderer({ tenantId, bundle, types, filters = [] }: { tenantId: string; bundle: AppBundle; types: ComponentType[]; filters?: PageFilter[] }) {
  const components = bundle.components.filter((c) => (types as string[]).includes(c.type));
  // Charts are drawn on a canvas, so they cannot read the CSS tokens: hand them the palette's series colours. The
  // first is the palette's strong tone, which also fills a colour card (`card: "color"`, ./color-card.tsx).
  const theme = activeTheme(bundle.app);
  const colors = theme?.chart;
  const byKey = new Map(bundle.collections.map((c) => [c.key, c]));

  // A form whose collection also has a table in this view opens from that table instead of standing alone; filter
  // chips move up above the cards they narrow (bento.ts, shared with the template preview).
  const { shown, formFor } = arrangeOverview(components);

  /**
   * Each component as a bento tile: spanning the columns its size gives it, as tall as its own content (SortableBento
   * packs them as masonry without holes), shrunk
   * as a whole when it has a design width and the column is narrower (Fit), and wrapped so holding or
   * right-clicking it opens its menu (ComponentMenu: delete). SortableBento lays the tiles out and moves them.
   */
  const tile = (comp: Comp): BentoTile => {
    const { size, fit } = tileOf(comp);
    const drawn = draw(comp);
    return {
      id: comp.id,
      // flex-col + grow on the card (one level down: ComponentMenu is display: contents), so the card fills its tile.
      size,
      className: "flex min-w-0 flex-col [&>*>*]:grow",
      node: (
        <ComponentMenu id={comp.id} title={comp.title} kind={KIND[comp.type as ComponentType] ?? comp.type}>
          {fit ? <Fit width={fit}>{drawn}</Fit> : drawn}
        </ComponentMenu>
      ),
    };
  };

  const draw = (comp: Comp) => {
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
    const data = { tenantId, col, comp, filters: filtersFor(col.id, filters) };
    // The Suspense key: a new key when this collection's filters change, so the card shows its skeleton and re-streams.
    const sk = `${comp.id}?${pageFilterKey(col.id, filters)}`;
    const key = `${comp.type}@${comp.version}`;
    switch (key) {
      case "summary_card@1":
        return (
          <Suspense key={sk} fallback={<Skeleton lines={1} />}>
            <SummaryCardCompareData {...data} config={comp.config as SummaryCardConfig} colors={colors} />
          </Suspense>
        );
      case "form@1":
        return <FormComponent key={comp.id} title={comp.title} config={comp.config as FormConfig} collection={col} />;
      case "table@1": {
        const form = formFor.get(col.key);
        return (
          <Suspense key={sk} fallback={<Skeleton lines={5} wide />}>
            <TableData {...data} config={comp.config as TableConfig} addForm={form && { title: form.title, config: form.config as FormConfig }} />
          </Suspense>
        );
      }
      case "chart@1":
        return (
          <Suspense key={sk} fallback={<Skeleton lines={4} />}>
            <SeriesChartData {...data} config={comp.config as ChartConfig} colors={colors} />
          </Suspense>
        );
      case "funnel@1":
        return (
          <Suspense key={sk} fallback={<Skeleton lines={4} />}>
            <FunnelData {...data} config={comp.config as FunnelConfig} colors={colors} />
          </Suspense>
        );
      case "heatmap@1":
        return (
          <Suspense key={sk} fallback={<Skeleton lines={4} />}>
            <HeatmapData {...data} config={comp.config as HeatmapConfig} colors={colors} />
          </Suspense>
        );
      case "burndown@1":
        return (
          <Suspense key={sk} fallback={<Skeleton lines={4} />}>
            <BurndownData {...data} config={comp.config as BurndownConfig} colors={colors} />
          </Suspense>
        );
      case "goal@1":
        return (
          <Suspense key={sk} fallback={<Skeleton lines={2} />}>
            <GoalData {...data} config={comp.config as GoalConfig} colors={colors} />
          </Suspense>
        );
      case "streak@1":
        return (
          <Suspense key={sk} fallback={<Skeleton lines={2} />}>
            <StreakData {...data} config={comp.config as StreakConfig} colors={colors} />
          </Suspense>
        );
      case "leaderboard@1":
        return (
          <Suspense key={sk} fallback={<Skeleton lines={5} />}>
            <LeaderboardData {...data} config={comp.config as LeaderboardConfig} colors={colors} />
          </Suspense>
        );
      case "upcoming@1":
        return (
          <Suspense key={sk} fallback={<Skeleton lines={5} />}>
            <UpcomingData {...data} config={comp.config as UpcomingConfig} colors={colors} />
          </Suspense>
        );
      case "kanban@1":
        return (
          <Suspense key={sk} fallback={<Skeleton lines={5} wide />}>
            <KanbanData {...data} config={comp.config as KanbanConfig} colors={colors} />
          </Suspense>
        );
      case "filter_chips@1":
        // Keyed by the component alone: the chips update optimistically and must not fall back to a skeleton on every tap.
        return (
          <Suspense key={comp.id} fallback={<Skeleton lines={1} />}>
            <FilterChipsData {...data} config={comp.config as FilterChipsConfig} />
          </Suspense>
        );
      case "calendar@1":
        return (
          <Suspense key={sk} fallback={<Skeleton lines={4} />}>
            <CalendarData {...data} config={comp.config as CalendarConfig} colors={colors} />
          </Suspense>
        );
      case "custom@1": {
        const config = comp.config as CustomConfig;
        return (
          <Suspense key={sk} fallback={<Skeleton lines={4} wide={config.wide} />}>
            <CustomData {...data} config={config} colors={colors} />
          </Suspense>
        );
      }
      default:
        return <Problem key={comp.id}>No renderer for {key}</Problem>;
    }
  };

  if (components.length === 0) return <div className="surface-muted px-6 py-10 text-center text-sm text-ink-3">Nothing to show in this view.</div>;
  return <SortableBento slug={bundle.app.slug} tiles={shown.map(tile)} />;
}
