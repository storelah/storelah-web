// The app page opens on the pay month it's in: a month picked earlier doesn't outlast the page, though other state does.
import { CALENDAR, PAY_MONTH } from "@storelah/shared/templates/expenses";

import { resetPeriods, stateKey, treeStore } from "@/renderer/tree/store";

const SLUG = "period-reset";
const cards = [
  { id: "pm", config: PAY_MONTH.config },
  { id: "cal", config: CALENDAR.config },
];

it("puts the one pay month back to the one under way, and leaves the rest", () => {
  const store = treeStore(SLUG);
  const pm = stateKey(PAY_MONTH.config, "pm", "pm");
  const info = stateKey(PAY_MONTH.config, "pm", "info");
  const day = stateKey(CALENDAR.config, "cal", "calDay");
  const eye = stateKey(CALENDAR.config, "cal", "showIncome");
  expect([pm, day, eye]).toEqual(["shared:pm", "shared:calDay", "shared:showIncome"]);
  store.getState().setValue(pm, 3);
  store.getState().setValue(info, true);
  store.getState().setValue(day, "2026-11-05");
  store.getState().setValue(eye, true);
  resetPeriods(SLUG, cards);
  expect(store.getState().values[pm]).toBeUndefined();
  expect(store.getState().values[info]).toBe(true);
  expect(store.getState().values[day]).toBe("2026-11-05");
  expect(store.getState().values[eye]).toBe(true);
});
