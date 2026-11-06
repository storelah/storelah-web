// Calendar, drawn from revision 2's card: its grid and marks, nothing under it until a date is picked, then the date,
// its cards and what was spent, which opens in place into the things bought, each opening its own entry.
import { act, fireEvent, screen } from "@testing-library/react-native";

import { CALENDAR } from "@storelah/shared/templates/expenses";

import { itemDetails, rowsOn } from "@/renderer/tree/dayCards";
import { limitFill } from "@/renderer/tree/limitBar";
import { keysOf, liftHeader } from "@/renderer/tree/pager";
import { canPick, marksOf, padsBefore } from "@/renderer/tree/payCalendar";
import { treeStore } from "@/renderer/tree/store";

import { drawCard, monthDays, NOW, SLUG, stateOf, TODAY_DATA } from "../../../test-utils/tree-fixture";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

jest.mock("@/features/record/RowDrawer", () => ({
  EntryDrawer: ({ table, id }: { table: string; id: string }) => {
    const { Text } = jest.requireActual("react-native");
    return <Text testID="entry-drawer-stub">{`${table} ${id}`}</Text>;
  },
}));

const SALARY = { type: "in", what: "Salary", amount: 3300, expected: false, id: "r1" };
const TO_MUM = {
  type: "out",
  what: "To Mum",
  amount: 300,
  expected: false,
  id: "c1",
  day: 5,
  from: "2026-06-25",
  until: null,
};
const NOV = monthDays(
  "2026-10-25",
  31,
  "2026-11-15",
  { "2026-11-05": 42, "2026-11-08": 38, "2026-11-15": 0 },
  { "2026-10-25": [SALARY], "2026-11-05": [TO_MUM], "2026-11-20": [{ ...TO_MUM, expected: true, what: "Myvi" }] },
);
/** What the days read gives for 5 November: two things bought. */
const BOUGHT = {
  kind: "days",
  days: [
    {
      day: "2026-11-05",
      count: 2,
      rows: [
        { id: "e1", data: { item: "GrabFood McD", category: "food", amount: 32 } },
        { id: "e2", data: { item: "Grab to the office", category: "transport", amount: 10 } },
      ],
    },
  ],
};
const novPage = {
  ...TODAY_DATA.pages["7"],
  page: { ...TODAY_DATA.pages["7"].page, days: NOV, ended: ["SPayLater ended 31 Jan"] },
  reads: { bought: BOUGHT },
};
const DATA = { ...TODAY_DATA, now: NOW, pages: { ...TODAY_DATA.pages, "7": novPage } };

const draw = () => drawCard(CALENDAR.config, DATA);
const pick = (date: string) => fireEvent.press(screen.getByTestId(`date-${date}`));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test("with no date picked nothing sits under the grid but an ended commitment's line", () => {
  draw();
  expect(screen.queryByTestId("key-Commitments")).toBeNull();
  expect(screen.queryByTestId("day")).toBeNull();
  expect(screen.getByText("SPayLater ended 31 Jan")).toBeTruthy();
});

test("a date: its heading, then its cards and what was spent, in place of the ended line", () => {
  draw();
  pick("2026-11-05");
  expect(screen.getByTestId("day-head")).toHaveTextContent("5th Novemberexpenses");
  expect(screen.getByTestId("day-item-To Mum")).toHaveTextContent(/To Mum/);
  expect(screen.getByTestId("day-item-To Mum")).toHaveTextContent(/Commitment/);
  expect(screen.getByTestId("day-spent")).toHaveTextContent(/SpentRM 42/);
  expect(screen.queryByText("SPayLater ended 31 Jan")).toBeNull();
  pick("2026-11-05");
  expect(screen.queryByTestId("day")).toBeNull();
});

test("Spent opens in place into a row per thing bought, its category and amount", () => {
  draw();
  pick("2026-11-05");
  expect(screen.queryByTestId("day-spent-rows")).toBeNull();
  fireEvent.press(screen.getByTestId("day-spent"));
  expect(screen.getByTestId("day-spent")).toBeExpanded();
  expect(screen.getByTestId("day-spent-row-e1")).toHaveTextContent("GrabFood McD  FoodRM 32.00");
  expect(screen.getByLabelText("Grab to the office, Transport, RM 10.00")).toBeTruthy();
  fireEvent.press(screen.getByTestId("day-spent"));
  expect(screen.queryByTestId("day-spent-rows")).toBeNull();
});

test("a thing bought opens its own entry, in its table's drawer", () => {
  draw();
  pick("2026-11-05");
  fireEvent.press(screen.getByTestId("day-spent"));
  fireEvent.press(screen.getByTestId("day-spent-row-e2"));
  expect(screen.getByTestId("entry-drawer-stub")).toHaveTextContent("expenses e2");
});

test("one card opens at a time, what was spent among them", () => {
  draw();
  pick("2026-11-05");
  fireEvent.press(screen.getByTestId("day-item-To Mum"));
  expect(screen.getByTestId("day-item-To Mum-more")).toHaveTextContent(/Every 5th/);
  fireEvent.press(screen.getByTestId("day-spent"));
  expect(screen.queryByTestId("day-item-To Mum-more")).toBeNull();
  expect(screen.getByTestId("day-spent-rows")).toBeTruthy();
  pick("2026-10-25");
  expect(screen.queryByTestId("day-spent-rows")).toBeNull();
  // Back on a date, and picked again after leaving it: its cards are closed.
  pick("2026-11-05");
  expect(screen.queryByTestId("day-spent-rows")).toBeNull();
  fireEvent.press(screen.getByTestId("day-spent"));
  pick("2026-11-05");
  pick("2026-11-05");
  expect(screen.queryByTestId("day-spent-rows")).toBeNull();
});

test("a date that has come with nothing spent says so, today says yet, and a date to come only has its items", () => {
  draw();
  pick("2026-11-02");
  expect(screen.getByTestId("day-nothing")).toHaveTextContent("Nothing spent");
  pick("2026-11-15");
  expect(screen.getByTestId("day-nothing")).toHaveTextContent("Nothing spent yet");
  pick("2026-11-20");
  expect(screen.queryByTestId("day-nothing")).toBeNull();
  expect(screen.getByTestId("day-item-Myvi")).toBeTruthy();
});

test("a swipe to another pay month moves the one every card follows and clears the date", () => {
  draw();
  pick("2026-11-05");
  fireEvent(screen.getByTestId("pager-k1-months"), "layout", { nativeEvent: { layout: { width: 300, height: 400 } } });
  const scroll = screen.getByTestId("pager-k1-months-scroll");
  fireEvent(scroll, "scrollBeginDrag");
  fireEvent(scroll, "momentumScrollEnd", { nativeEvent: { contentOffset: { x: 600, y: 0 } } });
  expect(stateOf("shared:pm")).toBe(8);
  expect(stateOf("shared:calDay")).toBeNull();
});

test("a date picked elsewhere reads as none off its page", () => {
  draw();
  act(() => treeStore(SLUG).getState().setValue("shared:calDay", "2026-12-01"));
  expect(screen.queryByTestId("day")).toBeNull();
});

describe("the calendar's rules", () => {
  test("Monday first", () => {
    expect(padsBefore("2026-10-26")).toBe(0);
    expect(padsBefore("2026-10-25")).toBe(6);
  });

  test("a day's marks", () => {
    const day = { date: "2026-11-05", spent: 42, when: "past" as const, limit: 30, items: [] };
    expect(marksOf(day)).toEqual([{ tone: "spend", plus: false }]);
    expect(marksOf({ ...day, spent: 0, items: [SALARY, TO_MUM] as never })).toEqual([
      { tone: "in", plus: true },
      { tone: "commit", plus: false },
    ]);
    expect(marksOf({ ...day, spent: 0, items: [{ ...SALARY, amount: -200 }] as never })).toEqual([
      { tone: "in", plus: false },
    ]);
    expect(marksOf({ ...day, spent: 42, limit: null })).toEqual([]);
  });

  test("a date can be picked once it has come or when something's on it", () => {
    const later = { date: "2026-11-20", spent: 0, when: "later" as const, limit: null };
    expect(canPick(later)).toBe(false);
    expect(canPick({ ...later, items: [TO_MUM] as never })).toBe(true);
    expect(canPick({ ...later, limit: 10 })).toBe(true);
  });

  test("a day's entries come from its days read; a day with none has none", () => {
    expect(rowsOn(BOUGHT.days, "2026-11-05").map((r) => r.id)).toEqual(["e1", "e2"]);
    expect(rowsOn(BOUGHT.days, "2026-11-06")).toEqual([]);
    expect(rowsOn(undefined, "2026-11-05")).toEqual([]);
  });

  test("details: a commitment still to come is Expected; an expected Salary repeats", () => {
    expect(itemDetails({ ...TO_MUM, expected: true } as never, "2026-11-05")).toContainEqual(["Status", "Expected"]);
    expect(
      itemDetails(
        { type: "in", what: "Salary", amount: 3300, expected: true, natural: "2026-11-25" } as never,
        "2026-11-25",
      ),
    ).toEqual([
      ["Date", "25 Nov 2026"],
      ["Repeats", "Every 25th"],
      ["Status", "Expected"],
    ]);
  });

  test("details: a posted Salary, a top-up and a row she typed, with no Last edited", () => {
    const row = { type: "in", what: "Salary", amount: 3300, expected: false } as const;
    expect(
      itemDetails({ ...row, about: { by: "app", repeats: 25, edited: "2026-10-25T09:05" } }, "2026-10-25"),
    ).toEqual([
      ["Date", "25 Oct 2026"],
      ["Repeats", "Every 25th"],
      ["Added by", "The app"],
    ]);
    expect(
      itemDetails({ ...row, about: { by: "app", addedTo: "Salary", edited: "2026-10-25T00:00" } }, "2026-10-25"),
    ).toContainEqual(["Added to", "Salary"]);
    expect(itemDetails({ ...row, about: { by: "you", edited: "2026-11-14T13:23" } }, "2026-11-14")).toEqual([
      ["Date", "14 Nov 2026"],
      ["Added by", "You"],
    ]);
  });

  test("revision 1's Daily limit goes red with a notch past the limit", () => {
    expect(limitFill(42, 32.77)).toEqual({ over: true, fill: 100, notch: (32.77 / 42) * 100 });
    expect(limitFill(21, 42)).toEqual({ over: false, fill: 50, notch: null });
    expect(limitFill(21, 0)).toEqual({ over: true, fill: 100, notch: 0 });
    expect(limitFill(0, 0)).toEqual({ over: false, fill: 0, notch: null });
  });

  test("the pager's keys run from the window's first to its last, and a head month stays out of the page", () => {
    expect(keysOf("payMonth", { first: 5, current: 7, last: 8 })).toEqual([5, 6, 7, 8]);
    const head = { b: "monthHeader", id: "h", text: "x" };
    const body = { b: "text", id: "t", text: "y" };
    const { header, kids } = liftHeader([{ b: "stack", id: "s", kids: [head, body] }]);
    expect(header).toEqual(head);
    expect(kids).toEqual([{ b: "stack", id: "s", kids: [body] }]);
    expect(liftHeader([body]).header).toBeNull();
  });
});
