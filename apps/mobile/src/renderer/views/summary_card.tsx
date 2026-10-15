// summary_card: the stub card until its native view lands; typed by its config and the data the server sends for it.
import { shortNumber, shortValue } from "@storelah/shared/format";
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { StubCard } from "./stub";
import { defineView, type RenderCtx, type ViewProps } from "./view";

function SummaryCardView({
  data: { value },
  ctx,
}: ViewProps<ConfigOf<"summary_card">, ComponentDataByType["summary_card"]>) {
  const field = ctx.field(ctx.config.field);
  // Shortened from 1,000 up so a long figure fits the tile, as on the web.
  const shown = ctx.config.aggregate === "count" || !field ? shortNumber(value) : shortValue(value, field);
  return <StubCard type="summary_card" ctx={ctx as RenderCtx<unknown>} glance={shown.short} />;
}

export const summaryCardView = defineView("summary_card", {
  skeleton: () => ({ lines: 1 }),
  Render: SummaryCardView,
});
