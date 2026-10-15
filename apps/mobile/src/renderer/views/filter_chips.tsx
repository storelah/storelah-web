// filter_chips: the stub card until its native view lands; typed by its config and the data the server sends for it.
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { StubCard } from "./stub";
import { defineView, type RenderCtx, type ViewProps } from "./view";

function FilterChipsView({ ctx }: ViewProps<ConfigOf<"filter_chips">, ComponentDataByType["filter_chips"]>) {
  return <StubCard type="filter_chips" ctx={ctx as RenderCtx<unknown>} />;
}

export const filterChipsView = defineView("filter_chips", {
  skeleton: () => ({ lines: 1 }),
  Render: FilterChipsView,
});
