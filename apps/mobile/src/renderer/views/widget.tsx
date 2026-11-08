// widget: a template's data-configured card (@storelah/shared/registry/types/widget.ts), drawn by its kind's view
// (renderer/widgets) from the generic blocks. The surface is Home's sheet (useGlance) or the app page; surfaceOf gives
// the kind's look there (its defaults under the config's `home` or `page`), and a widget not drawn there draws
// nothing. The data is the kind's own (WidgetData); one whose kind does not match its config is a Problem card.
import type { ComponentType } from "react";

import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import type { WidgetData } from "@storelah/shared/widgets/data";
import { expandTitle } from "@storelah/shared/widgets/derive";
import { surfaceOf } from "@storelah/shared/widgets/surface";

import { useGlance } from "../glance";
import { Problem } from "../Problem";
import { KINDS, type KindProps } from "../widgets";
import { defineView, type ViewProps } from "./view";

/** The data's own kind against the config's: the to-do kinds share one data shape. */
const sameKind = (cfg: WidgetConfig, data: WidgetData) =>
  data.kind === cfg.kind || (data.kind === "open_items" && cfg.kind === "item_board");

function WidgetView({ data, ctx }: ViewProps<WidgetConfig, WidgetData>) {
  const cfg = ctx.config;
  const on = useGlance() ? "home" : "page";
  const look = surfaceOf(cfg, on);
  if (!look) return null;
  if (!data || !sameKind(cfg, data)) {
    return <Problem message={`${ctx.title} could not be drawn.`} testID={`problem-${ctx.componentId}`} />;
  }
  const Kind = KINDS[cfg.kind] as ComponentType<KindProps<typeof cfg.kind>>;
  const title = expandTitle(look.title ?? ctx.title, ctx.today);
  return (
    <Kind cfg={cfg} data={data as KindProps<typeof cfg.kind>["data"]} ctx={ctx} look={look} title={title} on={on} />
  );
}

export const widgetView = defineView("widget", {
  skeleton: () => ({ lines: 3, wide: true }),
  Render: WidgetView,
});
