// The pay month above the cards, drawn from revision 9's component (board v93 pmSum): one sentence with its dates and
// what was spent in chips on the soft grey, the words Regular and the chips SemiBold at 17/24 (round 89), no full stops, whether this pay
// month is on track, and the amount's sheet of its figures, with the eye on Money in and the tiles of what a day may
// take.
import { act, fireEvent, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { CALENDAR, PAY_MONTH, SALARY_BREAKDOWN } from "@storelah/shared/templates/expenses";

import { treeStore } from "@/renderer/tree/store";
import { COLORS, EXPENSES_LOOK, FONTS } from "@/ui/tokens";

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
const open = () => fireEvent.press(screen.getByTestId("say-accent"));

test("one sentence: this pay month's dates and what was spent in chips, then how it stands against the plan", () => {
  draw();
  const sentence = screen.getByTestId("say");
  expect(sentence).toHaveTextContent("This pay month25 Oct – 24 Novyou've spentRM 806RM 108 over plan so far");
  expect(screen.getByLabelText("25th October to 24th November, change the start")).toBeTruthy();
  // Both chips on the soft grey, 26 tall, 7 at the sides, corners 8; the amount's words in Expenses' ink.
  const chip = { backgroundColor: COLORS.surface, height: 26, paddingHorizontal: 7, borderRadius: 8 };
  expect(screen.getByTestId("say-plain")).toHaveStyle(chip);
  expect(screen.getByTestId("say-accent")).toHaveStyle(chip);
  // Round 89: the design system's Heading, 17/24, the words Regular, the chips and the status SemiBold, 6 apart.
  const type = { fontSize: 17, lineHeight: 24, letterSpacing: -0.1 };
  expect(sentence).toHaveStyle({ gap: 6 });
  expect(screen.getByText("RM 806")).toHaveStyle({
    ...type,
    color: EXPENSES_LOOK.accentInk,
    fontFamily: FONTS.semibold,
  });
  expect(screen.getByText("This pay month")).toHaveStyle({ ...type, fontFamily: FONTS.regular });
  // Each chip wraps with the words before it as one unit (board v114: "you've spent [RM 806]" falls to line 2 together).
  const phrases = screen.getAllByTestId("say-phrase");
  expect(phrases.map((p) => p.props.children.length)).toEqual([2, 2]);
  expect(phrases[0]).toHaveTextContent("This pay month25 Oct – 24 Nov");
  expect(phrases[1]).toHaveTextContent("you've spentRM 806");
  for (const p of phrases) {
    expect(p).toHaveStyle({ flexDirection: "row", gap: 6 });
    expect(StyleSheet.flatten(p.props.style).flexWrap).toBeUndefined();
  }
  expect(sentence).toHaveStyle({ flexWrap: "wrap" });
  // The status in the sentence's own ink, on a line of its own.
  expect(screen.getByTestId("say-line")).toHaveStyle({
    ...type,
    color: COLORS.ink,
    fontFamily: FONTS.semibold,
    width: "100%",
  });
  // No title, ⓘ or ‹ › of its own: the months move by the chart's and the calendar's.
  expect(screen.queryByText("Pay month")).toBeNull();
  expect(screen.queryByLabelText("Earlier pay month")).toBeNull();
  expect(screen.queryByTestId("figures")).toBeNull();
});

test("on track says so; another cycle says what it spent, or is, with no status", () => {
  draw({ ...NOW, onTrack: true, cutDown: false, overPlan: 0, limit: 33 });
  expect(screen.getByTestId("say-line")).toHaveTextContent("You're on track");
  setShared("pm", 6);
  expect(screen.getByTestId("say")).toHaveTextContent("October's pay month25 Sep – 24 Octyou spentRM 806");
  expect(screen.queryByTestId("say-line")).toBeNull();
  setShared("pm", 8);
  expect(screen.getByTestId("say")).toHaveTextContent("December's pay month is25 Nov – 24 Dec");
  expect(screen.queryByTestId("say-accent")).toBeNull();
});

test("its dates open the start wheel on its pay month", () => {
  draw();
  fireEvent.press(screen.getByTestId("say-plain"));
  expect(screen.getByTestId("start-sheet-stub")).toHaveTextContent("pay month 7");
});

test("on Home it says this pay month, and either chip opens the app page", () => {
  const openApp = jest.fn();
  drawCards([{ config: PAY_MONTH.config, data: { ...TODAY_DATA, now: NOW } }], undefined, true, openApp);
  expect(screen.getByTestId("say")).toHaveTextContent(
    "This pay month25 Oct – 24 Novyou've spentRM 806RM 108 over plan so far",
  );
  fireEvent.press(screen.getByTestId("say-plain"));
  fireEvent.press(screen.getByTestId("say-accent"));
  expect(openApp).toHaveBeenCalledTimes(2);
  expect(screen.queryByTestId("start-sheet-stub")).toBeNull();
  expect(screen.queryByTestId("figures")).toBeNull();
});

test("the amount opens its figures in a sheet: each with its note, Money in with its eye, and what a day may take", () => {
  draw();
  open();
  expect(screen.getByTestId("figures")).toHaveTextContent(/This November/);
  expect(screen.getByTestId("figures")).toHaveTextContent(/25 Oct – 24 Nov/);
  // Shown until the eye hides it (revision 12, round 87).
  expect(screen.getByTestId("key-Money in")).toHaveTextContent(/Salary and additional incomeRM 3,300/);
  expect(screen.getByTestId("key-Commitments")).toHaveTextContent(/Leave on their own datesRM 2,030/);
  expect(screen.getByTestId("key-Spent")).toHaveTextContent(/So far this pay monthRM 806/);
  expect(screen.getByTestId("key-Planned savings")).toHaveTextContent(/20% of what's left after commitmentsRM 254/);
  expect(screen.getByTestId("tile-Planned a day")).toHaveTextContent(/RM 33Spread over 31 days/);
  expect(screen.getByTestId("tile-Now a day")).toHaveTextContent(/RM 22To stay on track/);
  expect(screen.queryByTestId("tile-Spent a day")).toBeNull();
});

test("the eye hides Money in, everywhere it's shown, and shows it again", () => {
  draw();
  open();
  fireEvent.press(screen.getByLabelText("Hide the amount"));
  expect(screen.getByTestId("key-Money in")).not.toHaveTextContent(/3,300/);
  expect(stateOf("shared:showIncome")).toBe(false);
  fireEvent.press(screen.getByLabelText("Show the amount"));
  expect(screen.getByTestId("key-Money in")).toHaveTextContent(/RM 3,300/);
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
  // A month ahead has spent nothing, so no amount opens it: its sheet, opened, still says so.
  // Its state is shared (revision 10): Calendar's ⓘ opens it too.
  act(() => treeStore(SLUG).getState().setValue("shared:info", true));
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
  // The sentence stays above the pager, the page on show's alone, as a month's header does.
  open();
  expect(screen.getAllByTestId("figures")).toHaveLength(1);
  fireEvent.press(screen.getByTestId("figures-close"));
  expect(screen.queryByTestId("figures")).toBeNull();
  expect(stateOf("shared:info")).toBe(false);
});

test("the calendar's ‹ waits until every card on the one pay month has that page, so they all move together", async () => {
  jest.useFakeTimers();
  const release: ((v: unknown) => void)[] = [];
  mockApiFetch.mockReset().mockImplementation(() => new Promise((done) => release.push(done)));
  const data = { ...TODAY_DATA, now: NOW, window: { first: 5, current: 7, last: 8 } };
  drawCards([
    { id: "c", config: CALENDAR.config, data },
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
