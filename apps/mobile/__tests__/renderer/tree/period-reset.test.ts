// The app page opens on the pay month it's in: a month picked earlier doesn't outlast the page, though other state does.
import { resetPeriods, stateKey, treeStore } from "@/renderer/tree/store";

const SLUG = "period-reset";
const cards = [
  {
    id: "k1",
    config: {
      state: { dayPm: { type: "period", default: "current", shared: true }, why: { type: "bool", default: false } },
    },
  },
  {
    id: "k2",
    config: { state: { calPm: { type: "period", default: "current" }, calDay: { type: "date", default: null } } },
  },
];

it("puts each period state back to its default, and leaves the rest", () => {
  const store = treeStore(SLUG);
  const day = stateKey(cards[0].config, "k1", "dayPm");
  const cal = stateKey(cards[1].config, "k2", "calPm");
  const why = stateKey(cards[0].config, "k1", "why");
  store.getState().setValue(day, 3);
  store.getState().setValue(cal, 2);
  store.getState().setValue(why, true);
  resetPeriods(SLUG, cards);
  expect(store.getState().values[day]).toBeUndefined();
  expect(store.getState().values[cal]).toBeUndefined();
  expect(store.getState().values[why]).toBe(true);
});
