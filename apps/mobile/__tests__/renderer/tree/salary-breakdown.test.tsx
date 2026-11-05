// Salary breakdown, drawn from the template's own card: the hidden amount and its eye, the bar and its key, the ring, and
// the arrows that step it.
import { fireEvent, screen } from "@testing-library/react-native";

import { slices } from "@/renderer/tree/ring";
import { COLORS } from "@/ui/tokens";

import { CALENDAR, SALARY_BREAKDOWN } from "../../../../../packages/shared/test/expenses-v2";
import { drawCards, NOW, stateOf, TODAY_DATA } from "../../../test-utils/tree-fixture";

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
const withCats = (page: (typeof TODAY_DATA.pages)["7"], extra: object = {}) => ({
  page: { ...page.page, ...extra },
  reads: { cats },
});
const DATA = {
  ...TODAY_DATA,
  now: NOW,
  pages: { "6": withCats(TODAY_DATA.pages["6"]), "7": withCats(TODAY_DATA.pages["7"]) },
};

const draw = (data: unknown = DATA) => drawCards([{ id: "s", config: SALARY_BREAKDOWN.config, data }]);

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

test("the eye also covers Money in on the calendar", () => {
  drawCards([
    { id: "s", config: SALARY_BREAKDOWN.config, data: DATA },
    { id: "c", config: CALENDAR.config, data: DATA },
  ]);
  expect(screen.getByTestId("key-Money in")).not.toHaveTextContent(/3,300/);
  fireEvent.press(screen.getByLabelText("Show the amount"));
  expect(screen.getByTestId("key-Money in")).toHaveTextContent(/RM 3,300/);
});

test("the bar draws Commitments, Spent and Kept by size, and leaves out a part with nothing in it", () => {
  draw();
  expect(screen.getByTestId("bar-Commitments").props.style).toEqual(
    expect.arrayContaining([expect.objectContaining({ flexGrow: 2030 })]),
  );
  expect(screen.getByTestId("bar-Spent")).toBeTruthy();
  expect(screen.getByTestId("bar-Kept")).toBeTruthy();
  draw({ ...DATA, pages: { ...DATA.pages, "7": withCats(TODAY_DATA.pages["7"], { keptShown: 0 }) } });
  expect(screen.queryByTestId("bar-Kept")).toBeNull();
});

test("its key says the figures alone, and red when Kept is below nothing", () => {
  draw();
  expect(screen.getByText("2,030")).toBeTruthy();
  expect(screen.getByText("806")).toBeTruthy();
  expect(screen.getByText("464")).toBeTruthy();
  draw({ ...DATA, pages: { ...DATA.pages, "7": withCats(TODAY_DATA.pages["7"], { kept: -120, keptShown: 0 }) } });
  const kept = screen.getByText("-120");
  expect(kept.props.style).toEqual(
    expect.arrayContaining([expect.arrayContaining([expect.objectContaining({ color: COLORS.over })])]),
  );
});

test("the ring and its key follow the month, largest first, each category keeping its shade", () => {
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

test("it's stepped by arrows, not a swipe, and can't go past its ends", () => {
  draw();
  expect(screen.getByTestId("head-month")).toHaveTextContent("November 2026");
  expect(screen.getByTestId("head-next")).toBeDisabled();
  fireEvent(screen.getByTestId("pager-s-months"), "layout", { nativeEvent: { layout: { width: 300, height: 400 } } });
  expect(screen.getByTestId("pager-s-months-scroll").props.scrollEnabled).toBe(false);
  fireEvent.press(screen.getByTestId("head-back"));
  expect(stateOf("s:salPm")).toBe(6);
  expect(screen.getByTestId("head-month")).toHaveTextContent("October 2026");
  expect(screen.getByTestId("head-back")).toBeDisabled();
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
