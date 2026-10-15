// form: the stub card until its native view lands; typed by its config and the data the server sends for it.
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { StubCard } from "./stub";
import { defineView, type RenderCtx, type ViewProps } from "./view";

function FormView({ ctx }: ViewProps<ConfigOf<"form">, ComponentDataByType["form"]>) {
  return <StubCard type="form" ctx={ctx as RenderCtx<unknown>} />;
}

export const formView = defineView("form", {
  skeleton: () => ({ lines: 3 }),
  Render: FormView,
});
