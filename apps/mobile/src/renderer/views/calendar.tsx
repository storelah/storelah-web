// calendar: the stub card until its native view lands; typed by its config and the data the server sends for it.
import type { ComponentDataByType } from "@storelah/shared/records/component-data";
import type { ConfigOf } from "@storelah/shared/registry/components";

import { StubCard } from "./stub";
import { defineView, type RenderCtx, type ViewProps } from "./view";

function CalendarView({ ctx }: ViewProps<ConfigOf<"calendar">, ComponentDataByType["calendar"]>) {
  return <StubCard type="calendar" ctx={ctx as RenderCtx<unknown>} />;
}

export const calendarView = defineView("calendar", {
  skeleton: () => ({ lines: 4 }),
  Render: CalendarView,
});
