// The pay month above the cards, drawn from revision 2's component: its header with ‹ › and its dates, and ⓘ's sheet
// of its figures, with the eye on Money in and the tiles of what a day may take.
import { act, fireEvent, screen } from "@testing-library/react-native";

import { PAY_MONTH, SALARY_BREAKDOWN } from "@storelah/shared/templates/expenses";

import { treeStore } from "@/renderer/tree/store";
import { COLORS } from "@/ui/tokens";

import { drawCard, drawCards, NOW, SLUG, stateOf, TODAY_DATA } from "../../../test-utils/tree-fixture";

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

const draw = (now: object = NOW) => drawCard(PAY_MONTH.config, { ...TODAY_DATA, now });
const setShared = (name: string, value: unknown) =>
  act(() => treeStore(SLUG).getState().setValue(`shared:${name}`, value));
const open = () => fireEvent.press(screen.getByTestId("head-info"));

test("the header: Pay month, its name, ⓘ, ‹ › and its dates", () => {
  draw();
  expect(screen.getByText("Pay month")).toBeTruthy();
  expect(screen.getByTestId("head-month")).toHaveTextContent("This November");
  expect(screen.getByLabelText("This November's summary")).toBeTruthy();
  expect(screen.getByTestId("head-pill")).toHaveTextContent("25 Oct – 24 Nov");
  expect(screen.getByLabelText("Earlier pay month")).toBeTruthy();
  expect(screen.queryByTestId("figures")).toBeNull();
});

test("‹ › move the one pay month every card follows, clear a picked day and stop at the ends", () => {
  draw();
  setShared("calDay", "2026-11-08");
  fireEvent.press(screen.getByTestId("head-next"));
  expect(stateOf("shared:pm")).toBe(8);
  expect(stateOf("shared:calDay")).toBeNull();
  expect(screen.getByTestId("head-month")).toHaveTextContent("December");
  expect(screen.getByTestId("head-next")).toBeDisabled();
  expect(screen.getByTestId("head-back")).toBeEnabled();
});

test("its dates open the start wheel on its pay month", () => {
  draw();
  fireEvent.press(screen.getByTestId("head-pill"));
  expect(screen.getByTestId("start-sheet-stub")).toHaveTextContent("pay month 7");
});

test("ⓘ opens its figures in a sheet: each with its note, Money in behind the eye, and what a day may take", () => {
  draw();
  open();
  expect(screen.getByTestId("figures")).toHaveTextContent(/This November/);
  expect(screen.getByTestId("figures")).toHaveTextContent(/25 Oct – 24 Nov/);
  expect(screen.getByTestId("key-Money in")).toHaveTextContent(/Salary and anything extra/);
  expect(screen.getByTestId("key-Money in")).not.toHaveTextContent(/3,300/);
  expect(screen.getByTestId("key-Commitments")).toHaveTextContent(/Leave on their own datesRM 2,030/);
  expect(screen.getByTestId("key-Spent")).toHaveTextContent(/So far this pay monthRM 806/);
  expect(screen.getByTestId("key-Saving planned")).toHaveTextContent(/20% of what's left after commitmentsRM 254/);
  expect(screen.getByTestId("tile-Planned a day")).toHaveTextContent(/RM 33Spread over 31 days/);
  expect(screen.getByTestId("tile-Now a day")).toHaveTextContent(/RM 21To stay on track/);
  expect(screen.queryByTestId("tile-Spent a day")).toBeNull();
});

test("the eye shows Money in, everywhere it's hidden, and hides it again", () => {
  draw();
  open();
  fireEvent.press(screen.getByLabelText("Show the amount"));
  expect(screen.getByTestId("key-Money in")).toHaveTextContent(/RM 3,300/);
  expect(stateOf("shared:showIncome")).toBe(true);
  fireEvent.press(screen.getByLabelText("Hide the amount"));
  expect(screen.getByTestId("key-Money in")).not.toHaveTextContent(/3,300/);
});

test("a pay month passed says what was spent in it, and on average a day", () => {
  draw();
  setShared("pm", 6);
  open();
  expect(screen.getByTestId("figures")).toHaveTextContent(/October/);
  expect(screen.getByTestId("key-Spent")).toHaveTextContent(/In October/);
  expect(screen.getByTestId("tile-Spent a day")).toHaveTextContent(/RM 26On average/);
  expect(screen.queryByTestId("tile-Now a day")).toBeNull();
});

test("a pay month ahead: Money in expected, nothing spent yet, and only what was planned a day", () => {
  draw();
  setShared("pm", 8);
  open();
  expect(screen.getByTestId("key-Money in")).toHaveTextContent(/Expected on payday/);
  expect(screen.getByTestId("key-Spent")).toHaveTextContent(/Nothing yet/);
  expect(screen.getByTestId("tile-Planned a day")).toBeTruthy();
  expect(screen.queryByTestId("tile-Now a day")).toBeNull();
  expect(screen.queryByTestId("tile-Spent a day")).toBeNull();
});

test("Now a day turns red once nothing is left", () => {
  draw({ ...NOW, limit: 0, pastIt: true });
  open();
  expect(screen.getByTestId("tile-Now a day")).toHaveTextContent(/RM 0/);
  expect(screen.getByText("RM 0")).toHaveStyle({ color: COLORS.over });
});

test("the sheet closes with its ✕, and opens on the page on show alone, though the pages beside it are drawn", () => {
  draw();
  fireEvent(screen.getByTestId("pager-k1-months"), "layout", { nativeEvent: { layout: { width: 300, height: 0 } } });
  open();
  expect(screen.getAllByTestId("figures")).toHaveLength(1);
  fireEvent.press(screen.getByTestId("figures-close"));
  expect(screen.queryByTestId("figures")).toBeNull();
  expect(stateOf("k1:info")).toBe(false);
});

test("‹ waits until every card on the one pay month has that page, so they all move together", async () => {
  jest.useFakeTimers();
  const release: ((v: unknown) => void)[] = [];
  mockApiFetch.mockReset().mockImplementation(() => new Promise((done) => release.push(done)));
  const data = { ...TODAY_DATA, now: NOW, window: { first: 5, current: 7, last: 8 } };
  drawCards([
    { id: "pm", config: PAY_MONTH.config, data },
    { id: "s", config: SALARY_BREAKDOWN.config, data },
  ]);
  setShared("pm", 6);
  fireEvent.press(screen.getByTestId("head-back"));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  const asked = mockApiFetch.mock.calls.map(([path]) => String(path)).filter((path) => path.includes("page=5"));
  expect(asked).toHaveLength(2);
  expect(stateOf("shared:pm")).toBe(6);
  await act(async () => {
    for (const done of release) done({ data: { pages: { "5": TODAY_DATA.pages["6"] } } });
    await jest.advanceTimersByTimeAsync(10);
  });
  expect(stateOf("shared:pm")).toBe(5);
  jest.useRealTimers();
});
