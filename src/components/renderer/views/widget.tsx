/** widget: a template's data-configured card. Loads its kind's data (src/lib/widget-data.ts); the web draws a plain fallback card. */
import type { WidgetData } from "@storelah/shared/widgets/data";
import { widgetData } from "@/lib/widget-data";
import { WidgetFallback } from "../WidgetFallback";
import { defineView } from "./view";

export const widgetView = defineView<"widget", WidgetData>("widget", {
  skeleton: () => ({ lines: 2, wide: true }),
  load: (ctx) => widgetData(ctx),
  render: (data, { title, config, today, field }) => <WidgetFallback title={title} config={config} data={data} today={today} field={field} />,
});
