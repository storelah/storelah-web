// custom: the stub card until its native view lands; typed by its config and the data the server sends for it.
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { StubCard } from "./stub";
import { defineView, type RenderCtx, type ViewProps } from "./view";

function CustomView({ ctx }: ViewProps<ConfigOf<"custom">, ComponentDataByType["custom"]>) {
  return <StubCard type="custom" ctx={ctx as RenderCtx<unknown>} />;
}

export const customView = defineView("custom", {
  skeleton: (config) => ({ lines: 4, wide: config.wide }),
  Render: CustomView,
});
