// Salary breakdown, drawn from revision 2's card: the hidden amount and its eye, the bar and its key in the calendar's
// colours, the ring in blue, and no month header of its own: it follows the one pay month, as every card does.
import { act, fireEvent, screen } from "@testing-library/react-native";

import { CALENDAR, DAILY_SPENDING, PAY_MONTH, SALARY_BREAKDOWN } from "@storelah/shared/templates/expenses";

import { qk } from "@/lib/api/queries/keys";
import { slices } from "@/renderer/tree/ring";
import { treeStore } from "@/renderer/tree/store";
import { COLORS } from "@/ui/tokens";

import { drawCards, NOW, SLUG, stateOf, TODAY_DATA } from "../../../test-utils/tree-fixture";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const cats = {
  kind: "series",
  count: 3,
  sum: 806,
  points: [
    { label: "Other", value: 100 },
    { label: "Food", value: 500 },
    { label: "Transport", value: 206 },
  ],
};
type Page = (typeof TODAY_DATA.pages)["7"];
const withCats = (page: Page, extra: object = {}) => ({ page: { ...page.page, ...extra }, reads: { cats } });
const DATA = {
  ...TODAY_DATA,
  now: NOW,
  pages: {
    // October's commitments were RM 1,850, before SPayLater started.
    "6": withCats(TODAY_DATA.pages["6"], { commitments: 1850 }),
    "7": withCats(TODAY_DATA.pages["7"]),
    "8": withCats(TODAY_DATA.pages["8"]),
  },
};

const draw = (data: unknown = DATA) => drawCards([{ id: "s", config: SALARY_BREAKDOWN.config, data }]);
const setShared = (name: string, value: unknown) =>
  act(() => treeStore(SLUG).getState().setValue(`shared:${name}`, value));

test("the salary starts hidden, and the eye shows and hides it", () => {
  draw();
  expect(screen.queryByTestId("income-shown")).toBeNull();
  expect(screen.getByLabelText("Amount hidden")).toBeTruthy();
  fireEvent.press(screen.getByLabelText("Show the amount"));
  expect(screen.getByTestId("income-shown")).toHaveTextContent("RM 3,300");
  expect(stateOf("shared:showIncome")).toBe(true);
  fireEvent.press(screen.getByLabelText("Hide the amount"));
  expect(screen.queryByTestId("income-shown")).toBeNull();
});

test("an app set up in Singapore dollars writes its card's amounts in them (round 64)", async () => {
  const { client } = draw();
  await act(async () => {
    client.setQueryData(qk.money(SLUG), { facts: { state: { currency: "SGD" } } });
    await new Promise((done) => setTimeout(done, 10));
  });
  fireEvent.press(screen.getByLabelText("Show the amount"));
  expect(screen.getByTestId("income-shown")).toHaveTextContent("S$3,300");
  expect(screen.getByTestId("income-shown")).not.toHaveTextContent("RM");
  fireEvent.press(screen.getByLabelText("Hide the amount"));
  // Covered, the prefix is the app's too.
  expect(screen.queryAllByText("RM")).toHaveLength(0);
  expect(screen.getAllByText("S$").length).toBeGreaterThan(0);
});

test("the eye also covers Money in on a calendar date", () => {
  jest.useFakeTimers();
  const salary = { type: "in", what: "Salary", amount: 3300, expected: false };
  const days = (TODAY_DATA.pages["7"].page.days as { date: string }[]).map((d) =>
    d.date === "2026-10-25" ? { ...d, items: [salary] } : d,
  );
  const withSalary = { ...DATA, pages: { ...DATA.pages, "7": withCats(TODAY_DATA.pages["7"], { days }) } };
  drawCards([
    { id: "s", config: SALARY_BREAKDOWN.config, data: withSalary },
    { id: "c", config: CALENDAR.config, data: withSalary },
  ]);
  // Revision 8: the day opens in its sheet.
  fireEvent.press(screen.getByTestId("cal-day-2026-10-25"));
  expect(screen.getByTestId("exp-day-sheet")).toBeTruthy();
  expect(screen.getByTestId("day-item-Salary")).not.toHaveTextContent(/3,300/);
  fireEvent.press(screen.getByLabelText("Show the amount"));
  expect(screen.getByTestId("day-item-Salary")).toHaveTextContent(/RM 3,300/);
  jest.useRealTimers();
});

test("the bar draws Commitments in orange, Spent in yellow and Kept in the app's chart colour, by size, leaving out a part with nothing", () => {
  draw();
  expect(screen.getByTestId("bar-Commitments")).toHaveStyle({ flexGrow: 2030, backgroundColor: COLORS.calCommit });
  expect(screen.getByTestId("bar-Spent")).toHaveStyle({ backgroundColor: COLORS.calSpend });
  expect(screen.getByTestId("bar-Kept")).toHaveStyle({ backgroundColor: COLORS.exp3 });
  draw({ ...DATA, pages: { ...DATA.pages, "7": withCats(TODAY_DATA.pages["7"], { keptShown: 0 }) } });
  expect(screen.queryByTestId("bar-Kept")).toBeNull();
});

test("its key says the figures alone, and red when Kept is below nothing", () => {
  draw();
  expect(screen.getByText("2,030")).toBeTruthy();
  expect(screen.getByText("806")).toBeTruthy();
  expect(screen.getByText("464")).toBeTruthy();
  draw({ ...DATA, pages: { ...DATA.pages, "7": withCats(TODAY_DATA.pages["7"], { kept: -120, keptShown: 0 }) } });
  expect(screen.getByText("-120")).toHaveStyle({ color: COLORS.over });
});

test("the ring and its key, largest first, each category keeping its blue shade", () => {
  draw();
  expect(screen.getByText("Spent on")).toBeTruthy();
  expect(screen.getByLabelText("Spent on Food RM 500, Transport RM 206, Other RM 100")).toBeTruthy();
  expect(screen.getByText("Food")).toBeTruthy();
});

test("no spending: no ring", () => {
  draw({
    ...DATA,
    pages: { ...DATA.pages, "7": { ...DATA.pages["7"], reads: { cats: { ...cats, points: [], count: 0, sum: 0 } } } },
  });
  expect(screen.queryByText("Spent on")).toBeNull();
});

test("it has no month header nor a swipe of its own: it follows the one pay month", () => {
  draw();
  expect(screen.queryByTestId("head-month")).toBeNull();
  fireEvent(screen.getByTestId("pager-s-months"), "layout", { nativeEvent: { layout: { width: 300, height: 400 } } });
  expect(screen.getByTestId("pager-s-months-scroll").props.scrollEnabled).toBe(false);
  setShared("pm", 6);
  expect(screen.getByText("1,850")).toBeTruthy();
});

test("one swipe moves all four cards, and the pay month's sentence names the one they're on", () => {
  drawCards([
    { id: "pm", config: PAY_MONTH.config, data: DATA },
    { id: "day", config: DAILY_SPENDING.config, data: DATA },
    { id: "cal", config: CALENDAR.config, data: DATA },
    { id: "s", config: SALARY_BREAKDOWN.config, data: DATA },
  ]);
  fireEvent(screen.getByTestId("pager-cal-months"), "layout", { nativeEvent: { layout: { width: 300, height: 400 } } });
  const scroll = screen.getByTestId("pager-cal-months-scroll");
  fireEvent(scroll, "scrollBeginDrag");
  fireEvent(scroll, "momentumScrollEnd", { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
  expect(stateOf("shared:pm")).toBe(6);
  expect(screen.getByTestId("say")).toHaveTextContent(/^October's pay month/);
  expect(screen.getByText("Spent each day in October")).toBeTruthy();
  expect(screen.getByText("1,850")).toBeTruthy();
});

test("slices run largest first and leave out what's nothing", () => {
  const parts = slices([
    { label: "Other", value: 100 },
    { label: "Food", value: 300 },
    { label: "None", value: 0 },
  ]);
  expect(parts.map((p) => p.label)).toEqual(["Food", "Other"]);
  expect(parts[0].at).toBe(0);
  expect(parts[1].at).toBeCloseTo(parts[0].dash + 2);
  expect(slices([{ label: "Food", value: 300 }])[0].dash).toBeCloseTo(2 * Math.PI * 47);
});

test("spending with no category is Other, together with the Other category", () => {
  const parts = slices([
    { label: "(none)", value: 50 },
    { label: "Other", value: 100 },
    { label: "Food", value: 120 },
  ]);
  expect(parts.map((p) => [p.label, p.amount])).toEqual([
    ["Other", 150],
    ["Food", 120],
  ]);
});
