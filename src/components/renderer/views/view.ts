/**
 * The view half of a component module (the spec half is src/lib/registry/types/<type>.ts): how one component type
 * gets its data and draws it. One file per type here, collected in ./index.ts, which the app page's Renderer and the
 * template preview both dispatch through, so a type is drawn the same way in both.
 *
 * Server side only (no directive): `load` runs SQL through src/lib/records*.ts; a template preview computes the same
 * data in memory from sample entries instead (the shared previewOverview); `render` hands either to the type's
 * renderer component (client or server) with the same props in every mode.
 */
import type { ReactNode } from "react";
import type { MoneyFacts } from "@storelah/shared/money/values";
import type { CollectionWithFields } from "@/lib/apps";
import type { Field } from "@/lib/db/schema";
import type { PageFilter } from "@/lib/page-filters";
import type { RelatedCol } from "@/lib/records-charts";
import type { ComponentType, ConfigOf, FormConfig } from "@/lib/registry/components";

/** live: the app page, data from the database. preview: a template page, data from sample entries. thumb: a gallery card's small picture of one. */
export type ViewMode = "live" | "preview" | "thumb";

export type { RelatedCol };

/**
 * What `load` gets: the page filters already narrowed to this component's collection, and `related` for a component
 * that also reads other collections of the app (a heatmap's `also`).
 */
export type LoadCtx<C> = {
  tenantId: string;
  col: CollectionWithFields;
  config: C;
  filters: PageFilter[];
  today: string;
  related: RelatedCol;
  /** The app's money facts, read once per request (src/lib/blocks-data.ts). Absent where nothing reads them. */
  money?: () => Promise<MoneyFacts | null>;
  /** What the data route asked of a `blocks` card: one page, or Home's current page only. */
  blocks?: { page?: string | null; surface?: "home" };
};

export type RenderCtx<C> = {
  mode: ViewMode;
  title: string;
  config: C;
  col: CollectionWithFields;
  today: string;
  /** The palette's chart colours (the first also fills a colour card). */
  colors?: string[];
  /** A field of the collection by key (undefined for no key or an unknown one). */
  field: (key: string | undefined) => Field | undefined;
  /** The app page only: the component row, its collection's page filters, and the form that opens from a table. */
  live?: { componentId: string; filters: PageFilter[]; addForm?: { title: string; config: FormConfig } };
};

export interface ComponentView<C, D = unknown> {
  /** The placeholder while the data loads (and the width of its error card): lines of text, and whether it spans the page. */
  skeleton(config: C): { lines: number; wide?: boolean };
  /**
   * The card's Suspense key. "filters" (default): it re-streams, skeleton first, when its collection's filters change.
   * "component": keyed by the component alone, for a card that updates optimistically (filter chips).
   */
  readonly streamKey?: "filters" | "component";
  /** Its data from the database. Absent for a component without data (a form): it is drawn at once. */
  load?(ctx: LoadCtx<C>): Promise<D>;
  render(data: D, ctx: RenderCtx<C>): ReactNode;
}

/** A view bound to its type, so its config is typed by the type's module. */
export function defineView<K extends ComponentType, D = undefined>(_type: K, view: ComponentView<ConfigOf<K>, D>): ComponentView<ConfigOf<K>, D> {
  return view;
}
