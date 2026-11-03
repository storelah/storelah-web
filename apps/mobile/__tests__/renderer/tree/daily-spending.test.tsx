// Daily spending, drawn from the template's own card: its figure, its reasoning in her numbers, and its chart.
import { act, fireEvent, screen } from "@testing-library/react-native";

import { chartMax, columnTip } from "@/renderer/tree/dayColumns";
import { treeStore } from "@/renderer/tree/store";

import { DAILY_SPENDING } from "../../../../../packages/shared/test/expenses-v2";
import { drawCard, drawCards, NOW, SLUG, stateOf, TODAY_DATA } from "../../../test-utils/tree-fixture";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const draw = (now: object = NOW, data: object = TODAY_DATA) => drawCard(DAILY_SPENDING.config, { ...data, now });
const setShared = (name: string, value: unknown) =>
  act(() => treeStore(SLUG).getState().setValue(`shared:${name}`, value));

test("shows what's left today, in a figure with its dotted caption", () => {
  draw();
  expect(screen.getByTestId("left-figure")).toHaveTextContent("RM 21");
  expect(screen.getByTestId("left-caption")).toHaveTextContent("left today");
  expect(screen.getByText("Daily spending")).toBeTruthy();
});

test("over: the size of it, in red words", () => {
  draw({ ...NOW, left: -24, over: true, overBy: 24, leftShare: 0 });
  expect(screen.getByTestId("left-figure")).toHaveTextContent("RM 24");
  expect(screen.getByTestId("left-caption")).toHaveTextContent("over today");
  expect(screen.getByLabelText("Over today's limit")).toBeTruthy();
});

test("the icon and the caption open and close the reasoning, in her numbers", () => {
  draw();
  expect(screen.queryByTestId("why")).toBeNull();
  fireEvent.press(screen.getByTestId("title-info"));
  const lines = screen.getByTestId("why");
  expect(lines).toHaveTextContent(/You planned to keep RM 254 \(20%\) after commitments\./);
  expect(lines).toHaveTextContent(/So you can spend RM 1,016 this month, or RM 33 a day\./);
  expect(lines).toHaveTextContent(/You've spent RM 806 so far\./);
  expect(lines).toHaveTextContent(/Cut down to RM 21 a day to stay on track\./);
  fireEvent.press(screen.getByTestId("left-caption"));
  expect(screen.queryByTestId("why")).toBeNull();
});

test("a first month's reasoning stops after two lines", () => {
  draw({ ...NOW, firstMonth: true, cutDown: false });
  fireEvent.press(screen.getByTestId("title-info"));
  const lines = screen.getByTestId("why");
  expect(lines).toHaveTextContent(/So you can spend/);
  expect(lines).not.toHaveTextContent(/You've spent/);
  expect(lines).not.toHaveTextContent(/stay on track/);
});

test("a first month with spending today adds only today's line", () => {
  draw({ ...NOW, firstMonth: true, cutDown: false, hasSpentToday: true, spentToday: 5, left: 16 });
  fireEvent.press(screen.getByTestId("title-info"));
  expect(screen.getByTestId("why")).toHaveTextContent(/Today's RM 5 leaves RM 16\./);
});

test("the last line follows her situation", () => {
  draw({ ...NOW, cutDown: false, pastIt: true, limit: 0, left: 0 });
  fireEvent.press(screen.getByTestId("title-info"));
  expect(screen.getByTestId("why")).toHaveTextContent(/That's past it, so nothing is left until payday\./);
});

test("the chart captions this pay month, and draws today, Payday and the recommended line", () => {
  draw();
  expect(screen.getAllByText("Spent each day since payday").length).toBe(1);
  expect(screen.getByText("Today")).toBeTruthy();
  expect(screen.getByText("Payday")).toBeTruthy();
  expect(screen.getAllByText("RM 33").length).toBeGreaterThan(0);
});

test("a day picked from the calendar becomes the heading, and its ✕ clears it", () => {
  draw();
  setShared("dayPick", "2026-11-08");
  expect(screen.getByTestId("day-picked")).toHaveTextContent("Sun 8 Nov · RM 38");
  fireEvent.press(screen.getByTestId("day-clear"));
  expect(screen.queryByTestId("day-picked")).toBeNull();
  expect(stateOf("shared:dayPick")).toBeNull();
});

test("a swipe to another month clears the pick and names that month", () => {
  draw();
  setShared("dayPick", "2026-11-08");
  const pager = screen.getByTestId("pager-k1-months");
  fireEvent(pager, "layout", { nativeEvent: { layout: { width: 300, height: 200 } } });
  const scroll = screen.getByTestId("pager-k1-months-scroll");
  fireEvent(scroll, "scrollBeginDrag");
  fireEvent(scroll, "momentumScrollEnd", { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
  expect(stateOf("shared:dayPm")).toBe(6);
  expect(stateOf("shared:dayPick")).toBeNull();
  expect(screen.getByText("Spent each day in October")).toBeTruthy();
});

test("a page set from elsewhere moves the chart and leaves the pick", () => {
  draw();
  fireEvent(screen.getByTestId("pager-k1-months"), "layout", { nativeEvent: { layout: { width: 300, height: 200 } } });
  setShared("dayPick", "2026-09-30");
  setShared("dayPm", 6);
  expect(stateOf("shared:dayPick")).toBe("2026-09-30");
  expect(screen.getByTestId("day-picked")).toHaveTextContent("Wed 30 Sep · RM 40");
});

test("a column's tip says its day, and today's says so", () => {
  const tips = { today: "today", empty: "Nothing yet", later: "Still to come" };
  expect(columnTip({ date: "2026-11-08", spent: 38, when: "past", limit: 33 }, tips)).toBe("8 Nov\nRM 38");
  expect(columnTip({ date: "2026-11-15", spent: 0, when: "today", limit: 21 }, tips)).toBe(
    "15 Nov, today\nNothing yet",
  );
  expect(columnTip({ date: "2026-11-15", spent: 4.5, when: "today", limit: 21 }, tips)).toBe("15 Nov, today\nRM 4.50");
  expect(columnTip({ date: "2026-11-20", spent: 0, when: "later", limit: null }, tips)).toBe("20 Nov\nStill to come");
});

test("the chart's top leaves room above its tallest column, and never drops below RM 60", () => {
  expect(chartMax([10], 20)).toBeCloseTo(63);
  expect(chartMax([10], 100)).toBeCloseTo(168);
  expect(chartMax([200], 33)).toBeCloseTo(210);
});

describe("on Home", () => {
  const onHome = () => drawCards([{ config: DAILY_SPENDING.config, data: TODAY_DATA }], undefined, true);

  test("the chart draws its current month with no pager of its own: Home is itself a sideways pager", () => {
    onHome();
    expect(screen.queryByTestId(/^pager-/)).toBeNull();
    expect(screen.getByText("Spent each day since payday")).toBeTruthy();
  });

  test("a day picked on the app page's chart doesn't show here", () => {
    onHome();
    setShared("dayPick", "2026-11-08");
    expect(screen.queryByTestId("day-picked")).toBeNull();
    expect(screen.getByText("Spent each day since payday")).toBeTruthy();
  });
});
