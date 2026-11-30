// The app page opens on the pay month it's in: a month picked earlier doesn't outlast the page, though other state does.
// Home reopens on this week with today picked and open: its own copy of a card's state goes back to its defaults.
import { CALENDAR, PAY_MONTH } from "@storelah/shared/templates/expenses";
import { WEEK_CARD } from "@storelah/shared/templates/todo";

import { homeOwner, resetHome, resetPeriods, sheetKey, stateKey, treeStore } from "@/renderer/tree/store";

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

it("puts Home's own week back to this one, today picked and open, and leaves the app page's and shared state", () => {
  const store = treeStore(SLUG);
  const week = [{ id: "week", config: WEEK_CARD.config }, ...cards];
  const home = (name: string) => stateKey(WEEK_CARD.config, homeOwner("week"), name);
  const page = stateKey(WEEK_CARD.config, "week", "wk");
  const shared = stateKey(PAY_MONTH.config, homeOwner("pm"), "pm");
  store.getState().setValue(home("wk"), "2026-11-23");
  store.getState().setValue(home("day"), "2026-11-25");
  store.getState().setValue(home("dayOpen"), false);
  store.getState().setValue(page, "2026-11-30");
  store.getState().setValue(shared, 4);
  resetHome(SLUG, week);
  expect([home("wk"), home("day"), home("dayOpen")].map((k) => store.getState().values[k])).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
  expect(store.getState().values[page]).toBe("2026-11-30");
  expect(store.getState().values[shared]).toBe(4);
});

it("opens the calendar on the Heatmap again and closes a day sheet left open, keeping the day picked", () => {
  const store = treeStore(SLUG);
  const view = stateKey(CALENDAR.config, "cal", "calView");
  const day = stateKey(CALENDAR.config, "cal", "calDay");
  const sheet = sheetKey(day, "cal");
  store.getState().setValue(view, "act");
  store.getState().setValue(day, "2026-11-05");
  store.getState().setValue(sheet, "2026-11-05");
  resetPeriods(SLUG, cards);
  expect(store.getState().values[view]).toBeUndefined();
  expect(store.getState().values[sheet]).toBeUndefined();
  expect(store.getState().values[day]).toBe("2026-11-05");
});
