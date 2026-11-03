// Calendar, drawn from the template's own card: its grid and marks, a day's cards, the Daily limit, and `Spent ›`, which
// fetches its page before the chart glides there.
import { act, fireEvent, screen } from "@testing-library/react-native";

import { limitFill } from "@/renderer/tree/limitBar";
import { itemDetails } from "@/renderer/tree/dayCards";
import { keysOf, liftHeader } from "@/renderer/tree/pager";
import { canPick, marksOf, padsBefore } from "@/renderer/tree/payCalendar";
import { treeStore } from "@/renderer/tree/store";

import { CALENDAR, DAILY_SPENDING } from "../../../../../packages/shared/test/expenses-v2";
import { drawCard, drawCards, monthDays, NOW, SLUG, stateOf, TODAY_DATA } from "../../../test-utils/tree-fixture";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
const mockApiFetch = jest.fn();
jest.mock("@/lib/api/client", () => ({
  ...jest.requireActual("@/lib/api/client"),
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

jest.mock("@/features/numbers/StartSheet", () => ({
  StartSheet: ({ pm }: { pm: number }) => {
    const { Text } = jest.requireActual("react-native");
    return <Text testID="start-sheet-stub">{`pay month ${pm}`}</Text>;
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
).map((d) => (d.date === "2026-11-05" ? { ...d, limit: 32.77 } : d));

const novPage = {
  ...TODAY_DATA.pages["7"],
  page: { ...TODAY_DATA.pages["7"].page, days: NOV, year: 2026 },
};
const DATA = {
  ...TODAY_DATA,
  now: NOW,
  window: { first: 5, current: 7, last: 13 },
  pages: { "6": TODAY_DATA.pages["6"], "7": novPage, "8": novPage },
};

const draw = () => drawCard(CALENDAR.config, DATA);
const pick = (date: string) => fireEvent.press(screen.getByTestId(`date-${date}`));

beforeEach(() => {
  mockApiFetch.mockReset();
});

test("the month's name and its dates' pill stay above the pager", () => {
  draw();
  expect(screen.getByTestId("head-month")).toHaveTextContent("November 2026");
  expect(screen.getByTestId("head-pill")).toHaveTextContent("25 Oct – 24 Nov");
});

test("under the grid, rows of Money in, Commitments and Spent, with Money in hidden", () => {
  draw();
  expect(screen.getByTestId("key-Money in")).not.toHaveTextContent(/3,300/);
  expect(screen.getByTestId("key-Commitments")).toHaveTextContent(/RM 2,030/);
  expect(screen.getByTestId("key-Spent")).toHaveTextContent(/RM 806/);
  expect(screen.getAllByLabelText("Amount hidden").length).toBeGreaterThan(0);
  act(() => treeStore(SLUG).getState().setValue("shared:showIncome", true));
  expect(screen.getByTestId("key-Money in")).toHaveTextContent(/RM 3,300/);
});

test("a date replaces the rows with its cards, and tapping it again brings them back", () => {
  jest.useFakeTimers();
  draw();
  pick("2026-11-05");
  expect(screen.queryByTestId("key-Commitments")).toBeNull();
  expect(screen.getByTestId("day-item-To Mum")).toHaveTextContent(/To Mum/);
  expect(screen.getByTestId("day-item-To Mum")).toHaveTextContent(/Commitment/);
  expect(screen.getByTestId("day-spent")).toHaveTextContent(/Spent/);
  pick("2026-11-05");
  expect(screen.getByTestId("key-Commitments")).toBeTruthy();
  jest.useRealTimers();
});

test("a card opens in place to its details, one at a time", () => {
  jest.useFakeTimers();
  draw();
  pick("2026-10-25");
  fireEvent.press(screen.getByTestId("day-item-Salary"));
  expect(screen.getByTestId("day-item-Salary-more")).toHaveTextContent(/Date.*25 Oct 2026/);
  pick("2026-11-05");
  expect(screen.queryByTestId("day-item-Salary-more")).toBeNull();
  fireEvent.press(screen.getByTestId("day-item-To Mum"));
  expect(screen.getByTestId("day-item-To Mum-more")).toHaveTextContent(/Every 5th/);
  expect(screen.getByTestId("day-item-To Mum-more")).toHaveTextContent(/Ongoing/);
  fireEvent.press(screen.getByTestId("day-item-To Mum"));
  expect(screen.queryByTestId("day-item-To Mum-more")).toBeNull();
  jest.useRealTimers();
});

test("a date that has come with nothing on it says so; today says yet; a date to come has no limit bar", () => {
  jest.useFakeTimers();
  draw();
  pick("2026-11-02");
  expect(screen.getByTestId("day-nothing")).toHaveTextContent("Nothing spent");
  pick("2026-11-15");
  expect(screen.getByTestId("day-nothing")).toHaveTextContent("Nothing spent yet");
  pick("2026-11-20");
  expect(screen.queryByTestId("day-nothing")).toBeNull();
  expect(screen.queryByTestId("limit")).toBeNull();
  jest.useRealTimers();
});

test("the Daily limit goes red with a notch past the limit", () => {
  jest.useFakeTimers();
  draw();
  pick("2026-11-05");
  expect(screen.getByTestId("limit")).toHaveTextContent(/RM 42/);
  expect(screen.getByTestId("limit")).toHaveTextContent(/RM 32.77/);
  expect(screen.getByTestId("limit-notch")).toBeTruthy();
  jest.useRealTimers();
  expect(limitFill(42, 32.77)).toEqual({ over: true, fill: 100, notch: (32.77 / 42) * 100 });
  expect(limitFill(21, 42)).toEqual({ over: false, fill: 50, notch: null });
  expect(limitFill(21, 0)).toEqual({ over: true, fill: 100, notch: 0 });
  expect(limitFill(0, 0)).toEqual({ over: false, fill: 0, notch: null });
});

test("Spent › picks the day, scrolls to Daily spending, fetches its page and only then slides the chart there", async () => {
  jest.useFakeTimers();
  let release: (v: unknown) => void = () => {};
  mockApiFetch.mockImplementation(
    () =>
      new Promise((done) => {
        release = done;
      }),
  );
  const toCard = jest.fn();
  const dailyData = { ...TODAY_DATA, window: { first: 0, current: 7, last: 7 } };
  const calData = {
    ...DATA,
    window: { first: 5, current: 7, last: 13 },
    pages: { "5": { ...novPage, page: { ...novPage.page, key: 5 } }, "6": novPage, "7": novPage },
  };
  drawCards(
    [
      { id: "cal", config: CALENDAR.config, data: calData },
      { id: "day", config: { ...DAILY_SPENDING.config, key: "daily_spending" }, data: dailyData },
    ],
    { toCard },
  );
  const store = treeStore(SLUG);
  // The calendar stands on a pay month the chart's batch didn't send.
  act(() => store.getState().setValue("cal:calPm", 5));
  pick("2026-11-05");
  fireEvent.press(screen.getAllByTestId("day-spent")[0]);
  expect(stateOf("shared:dayPick")).toBe("2026-11-05");
  expect(toCard).toHaveBeenCalledWith("day");
  // The page is asked for at once, and the chart stays put until it's here.
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  expect(mockApiFetch).toHaveBeenCalledWith(expect.stringContaining("page=5"));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(400);
  });
  expect(stateOf("shared:dayPm")).toBeUndefined();
  await act(async () => {
    release({ data: { pages: { "5": TODAY_DATA.pages["6"] } } });
    await jest.advanceTimersByTimeAsync(10);
  });
  expect(stateOf("shared:dayPm")).toBe(5);
  jest.useRealTimers();
});

test("the arrows step the month, clear the pick and stop at the window's ends", () => {
  jest.useFakeTimers();
  draw();
  pick("2026-11-05");
  fireEvent.press(screen.getByTestId("head-next"));
  expect(stateOf("k1:calPm")).toBe(8);
  expect(stateOf("k1:calDay")).toBeNull();
  jest.useRealTimers();
});

test("the pill opens the start wheel on its pay month", () => {
  draw();
  expect(screen.queryByTestId("start-sheet-stub")).toBeNull();
  fireEvent.press(screen.getByTestId("head-pill"));
  expect(screen.getByTestId("start-sheet-stub")).toHaveTextContent(/^pay month \d+$/);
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

  test("details: a posted Salary, a top-up and a row she typed", () => {
    const row = { type: "in", what: "Salary", amount: 3300, expected: false } as const;
    expect(
      itemDetails({ ...row, about: { by: "app", repeats: 25, edited: "2026-10-25T09:05" } }, "2026-10-25"),
    ).toEqual([
      ["Date", "25 Oct 2026"],
      ["Repeats", "Every 25th"],
      ["Added by", "The app"],
      ["Last edited", "25 Oct 2026, 9.05 am"],
    ]);
    expect(
      itemDetails({ ...row, about: { by: "app", addedTo: "Salary", edited: "2026-10-25T00:00" } }, "2026-10-25"),
    ).toContainEqual(["Added to", "Salary"]);
    expect(itemDetails({ ...row, about: { by: "you", edited: "2026-11-14T13:23" } }, "2026-11-14")).toEqual([
      ["Date", "14 Nov 2026"],
      ["Added by", "You"],
      ["Last edited", "14 Nov 2026, 1.23 pm"],
    ]);
    expect(
      itemDetails(
        { type: "in", what: "Salary", amount: 3300, expected: true, natural: "2026-11-30", day: "last" },
        "2026-11-30",
      ),
    ).toContainEqual(["Repeats", "Every Last day"]);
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
