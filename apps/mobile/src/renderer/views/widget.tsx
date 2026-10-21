// widget: a template's data-configured card, drawn from the generic blocks. Placeholder until the blocks are wired:
// nothing drawn.
import { defineView } from "./view";

export const widgetView = defineView("widget", {
  skeleton: () => ({ lines: 2, wide: true }),
  Render: () => null,
});
