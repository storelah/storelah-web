/** widget: a template's data-configured card. Placeholder until its loader and fallback card land: no rows, nothing drawn. */
import type { WidgetData } from "@storelah/shared/widgets/data";
import { defineView } from "./view";

export const widgetView = defineView<"widget", WidgetData>("widget", {
  skeleton: () => ({ lines: 2, wide: true }),
  load: async () => ({ kind: "entries", rows: [], total: 0 }),
  render: () => null,
});
