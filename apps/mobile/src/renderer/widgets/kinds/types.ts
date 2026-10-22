// What every widget kind is handed: its config, its data (narrowed to its kind), the card's context, and its look on
// the surface it is drawn on (surfaceOf: the kind's defaults under the config's `home` or `page`).
import type { ComponentType } from "react";

import type { WidgetConfig, WidgetKind, WidgetSurface } from "@storelah/shared/registry/types/widget";
import type { Surface } from "@storelah/shared/widgets/surface";
import type { ItemRow, WidgetData } from "@storelah/shared/widgets/data";

import type { RenderCtx } from "../../views/view";

/** The data of kind `K` (the two to-do kinds share one shape). */
export type DataOf<K extends WidgetKind> = K extends "open_items" | "item_board"
  ? Extract<WidgetData, { items: ItemRow[] }>
  : Extract<WidgetData, { kind: K }>;

export type KindProps<K extends WidgetKind> = {
  cfg: WidgetConfig;
  data: DataOf<K>;
  ctx: RenderCtx<WidgetConfig>;
  look: WidgetSurface;
  /** The card's title on this surface, "{month}" written out ("October"). */
  title: string;
  on: Surface;
};

export type KindView<K extends WidgetKind> = ComponentType<KindProps<K>>;

/** By count (no field, or `aggregate: "count"`) or by the field's value. */
export const byOf = (cfg: WidgetConfig): "count" | "value" =>
  cfg.aggregate === "count" || !cfg.field ? "count" : "value";
