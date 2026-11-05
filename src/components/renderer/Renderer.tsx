/**
 * The shell's renderer: draws component rows through their type's view (./views, one per type of the registry).
 * Config was validated (and migrated to the latest version) in getAppBundle; an invalid config renders an error
 * card, never a crash.
 *
 * This is a Server Component. Each data component is its own async component behind its own Suspense boundary and
 * runs its own query (its view's `load`, through src/lib/records*.ts), so the page shell appears at once and every
 * card streams in when its query returns. No component receives rows it does not draw. Every load is timed
 * (src/lib/usage/card-timing.ts): its latency per type, and a log line for a slow card.
 *
 * Page filters (`filters`, the chips' `?f=`, src/lib/page-filters.ts) reach every data component's load narrowed to
 * its own collection; each loader ANDs them in (records.ts `pageWhere`). They are part of the card's Suspense key, so
 * a card re-streams when the filters on its collection change (filter chips excepted: views/filter_chips.tsx).
 */
import { Fragment, Suspense, type ReactNode } from "react";
import { unstable_rethrow } from "next/navigation";
import type { AppBundle } from "@/lib/apps";
import { filtersFor, pageFilterKey, type PageFilter } from "@/lib/page-filters";
import { collectionOf, isComponentType, KIND, latestVersion, typed, type ComponentType } from "@/lib/registry/components";
import { activeTheme } from "@/lib/themes";
import { moneyMemo } from "@/lib/blocks-data";
import { serverToday } from "@/lib/money/clock";
import { timeCard, type CardMeta } from "@/lib/usage/card-timing";
import { ComponentMenu } from "./ComponentMenu";
import { Fit } from "./Fit";
import { isLayoutFixed } from "@storelah/shared/templates/spec";
import { SortableBento, StaticBento, type BentoTile } from "./SortableBento";
import { arrangeOverview, tileOf } from "./bento";
import { viewFor, type ComponentView, type LoadCtx, type RelatedCol, type RenderCtx } from "./views";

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

/** Runs one card's load (timed); a failed query becomes an error card for that component only. */
async function Card({ view, load, ctx, meta, wide }: { view: ComponentView<unknown>; load: LoadCtx<unknown>; ctx: RenderCtx<unknown>; meta: CardMeta; wide?: boolean }) {
  let data: unknown;
  try {
    data = await timeCard(meta, () => view.load!(load));
  } catch (e) {
    unstable_rethrow(e);
    console.error(e);
    return (
      <Problem wide={wide}>
        <strong>{ctx.title}</strong> could not be loaded.
      </Problem>
    );
  }
  return view.render(data, ctx);
}

export function Renderer({ tenantId, bundle, types, filters = [] }: { tenantId: string; bundle: AppBundle; types: ComponentType[]; filters?: PageFilter[] }) {
  const components = bundle.components.filter((c) => (types as string[]).includes(c.type));
  // The app's cards are its template's: none to remove or move, so no menu and no drag.
  const fixed = isLayoutFixed(bundle.app.config);
  // Charts are drawn on a canvas, so they cannot read the CSS tokens: hand them the palette's series colours. The
  // first is the palette's strong tone, which also fills a colour card (`card: "color"`, ./color-card.tsx).
  const theme = activeTheme(bundle.app);
  const colors = theme?.chart;
  const byKey = new Map(bundle.collections.map((c) => [c.key, c]));
  const today = serverToday();
  // Every card of the page reads the app's money facts from one read (src/lib/blocks-data.ts).
  const money = moneyMemo(tenantId, bundle.app, today);
  // Another collection a card also reads (a heatmap's `also`), with its own page filters.
  const related: RelatedCol = (key) => {
    const other = byKey.get(key);
    return other ? { col: other, filters: filtersFor(other.id, filters) } : undefined;
  };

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
      node: fixed ? (
        <div className="contents">{fit ? <Fit width={fit}>{drawn}</Fit> : drawn}</div>
      ) : (
        <ComponentMenu id={comp.id} title={comp.title} kind={isComponentType(comp.type) ? KIND[comp.type] : comp.type}>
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
    const view = viewFor(comp.type);
    if (!view || !isComponentType(comp.type) || comp.version !== latestVersion(comp.type)) return <Problem key={comp.id}>No renderer for {`${comp.type}@${comp.version}`}</Problem>;
    const config = comp.config;
    const key = collectionOf(config);
    const col = key ? byKey.get(key) : undefined;
    if (!col) return <Problem key={comp.id}>Unknown collection {key}</Problem>;
    const own = filtersFor(col.id, filters);
    // A table opens its collection's form (arrangeOverview folded it in).
    const formRow = comp.type === "table" ? formFor.get(col.key) : undefined;
    const form = formRow ? typed(formRow) : null;
    const ctx: RenderCtx<unknown> = {
      mode: "live",
      title: comp.title,
      config,
      col,
      today,
      colors,
      field: (k) => (k ? col.fields.find((f) => f.key === k) : undefined),
      live: { componentId: comp.id, filters: own, addForm: form?.type === "form" ? { title: form.title, config: form.config } : undefined },
    };
    if (!view.load) return <Fragment key={comp.id}>{view.render(undefined, ctx)}</Fragment>;
    const { lines, wide } = view.skeleton(config);
    // The Suspense key: a new key when this collection's filters change, so the card shows its skeleton and re-streams.
    const sk = view.streamKey === "component" ? comp.id : `${comp.id}?${pageFilterKey(col.id, filters)}`;
    return (
      <Suspense key={sk} fallback={<Skeleton lines={lines} wide={wide} />}>
        <Card view={view} load={{ tenantId, col, config, filters: own, today, related, money }} ctx={ctx} meta={{ type: comp.type, componentId: comp.id, collectionId: col.id }} wide={wide} />
      </Suspense>
    );
  };

  if (components.length === 0) return <div className="surface-muted px-6 py-10 text-center text-sm text-ink-3">Nothing to show in this view.</div>;
  return fixed ? <StaticBento tiles={shown.map(tile)} /> : <SortableBento slug={bundle.app.slug} tiles={shown.map(tile)} />;
}
