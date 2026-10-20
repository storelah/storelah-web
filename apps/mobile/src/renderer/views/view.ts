// The native half of a component module (the spec half is @storelah/shared/registry/types/<type>.ts; web:
// src/components/renderer/views/view.ts): how one component type draws the data the server computed for it. The data
// comes from GET /api/apps/[slug]/data (the web view's `load`, run on the server), typed per component by
// ComponentDataByType, so a view never queries on its own. One file per type here, collected in ./index.ts.
import type { ComponentType as ReactComponent } from "react";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { PageFilter } from "@storelah/shared/records/filters";
import type { ComponentType, ConfigOf, FormConfig } from "@storelah/shared/registry/components";

export type Collection = ResponseOf<"app">["collections"][number];
export type Field = Collection["fields"][number];

export type RenderCtx<C> = {
  /** The component row's id (chips refetch it alone; edit mode moves it). */
  componentId: string;
  /** The app's slug, for links and the page filters' route. */
  slug: string;
  title: string;
  config: C;
  col: Collection;
  /** The server's day (YYYY-MM-DD, app time zone): never the phone's clock. */
  today: string;
  /** The app zone's wall clock ("YYYY-MM-DDTHH:MM", @storelah/shared/render/due appNow): tests pin it; absent, read now. */
  now?: string;
  /** The palette's chart colours (the first also fills a colour card); undefined for an uncoloured app. */
  colors?: string[];
  /** A field of the collection by key (undefined for no key or an unknown one). */
  field: (key: string | undefined) => Field | undefined;
  /** The page filters on this component's collection, and every page filter as the route spells them (`?f=`). */
  filters: PageFilter[];
  f: readonly string[];
  /** Replaces every page filter (`?f=`) at once: the filter chips' tap. Absent where the page cannot be filtered. */
  setFilters?: (f: string[]) => void;
  /** The form that opens from a table (arrangeOverview folded it in). */
  addForm?: { title: string; config: FormConfig };
};

export type ViewProps<C, D> = { data: D; ctx: RenderCtx<C> };

export interface MobileView<C, D> {
  /** The placeholder while the data loads: lines of text, and whether it spans the page. */
  skeleton(config: C): { lines: number; wide?: boolean };
  /** Draws the data as a card (ColorCard, with the config's card look) or, for chips, as bare content. */
  Render: ReactComponent<ViewProps<C, D>>;
}

/** A view bound to its type: its config typed by the type's module, its data by what the server sends for it. */
export function defineView<K extends ComponentType>(
  _type: K,
  view: MobileView<ConfigOf<K>, ComponentDataByType[K]>,
): MobileView<ConfigOf<K>, ComponentDataByType[K]> {
  return view;
}
