// Today and Daily spending, drawn from revision 3's cards: what's left today, today's limit beside what was planned,
// its reasoning in a sheet in two sentences, and its chart with what was planned behind the days up to today and the
// forecast ahead.
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { DAILY_SPENDING, TODAY_CARD } from "@storelah/shared/templates/expenses";

import { chartMax, columnTip, zoneWidth } from "@/renderer/tree/dayColumns";
import { treeStore } from "@/renderer/tree/store";
import { COLORS } from "@/ui/tokens";

import { drawCard, drawCards, inCard, NOW, SLUG, stateOf, TODAY_DATA } from "../../../test-utils/tree-fixture";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const draw = (now: object = NOW, data: object = TODAY_DATA) => drawCard(DAILY_SPENDING.config, { ...data, now });
const setShared = (name: string, value: unknown) =>
  act(() => treeStore(SLUG).getState().setValue(`shared:${name}`, value));

describe("Today", () => {
  test("what's left today, with no bar and no percentage", () => {
    drawCard(TODAY_CARD.config, { ...TODAY_DATA, now: NOW });
    expect(screen.getByTestId("left-figure")).toHaveTextContent("RM 21");
    expect(screen.getByText("left today")).toBeTruthy();
    expect(screen.queryByLabelText(/today's limit/)).toBeNull();
  });

  test("over: the size of it, in red", () => {
    drawCard(TODAY_CARD.config, { ...TODAY_DATA, now: { ...NOW, left: -24, over: true, overBy: 24 } });
    expect(screen.getByTestId("left-figure")).toHaveTextContent("RM 24");
    expect(screen.getByText("over today")).toBeTruthy();
    expect(screen.getByTestId("left-figure")).toHaveStyle({ color: COLORS.over });
  });
});

describe("Daily spending", () => {
  test("today's limit, with what was planned struck through beside it", () => {
    draw();
    expect(screen.getByTestId("rate-figure")).toHaveTextContent("RM 21");
    expect(screen.getByTestId("rate-was")).toHaveTextContent("RM 33");
    expect(screen.getByLabelText("planned RM 33")).toBeTruthy();
    expect(screen.getByText("a day")).toBeTruthy();
  });

  test("nothing struck when the two read the same; red once nothing is left", () => {
    draw({ ...NOW, limit: 33.2 });
    expect(screen.queryByTestId("rate-was")).toBeNull();
    draw({ ...NOW, limit: 0, pastIt: true, cutDown: false });
    expect(screen.getByTestId("rate-figure")).toHaveStyle({ color: COLORS.over });
  });

  test("the icon opens the reasoning in a sheet, in her numbers, two sentences with each figure a chip", () => {
    draw();
    expect(screen.queryByTestId("why")).toBeNull();
    fireEvent.press(screen.getByTestId("title-info"));
    expect(screen.getByText("Why RM 21 a day")).toBeTruthy();
    expect(screen.getByTestId("whyLines").props.accessibilityLabel).toBe(
      "Your balance after commitments is RM 1,270 and you save RM 254 of it, so you can spend RM 1,016 this month, or RM 33 a day. " +
        "You've spent RM 806 so far, so cut down to RM 21 a day to stay on track.",
    );
    // Each figure in its own chip, the full stop kept right after the last.
    const lines = within(screen.getByTestId("whyLines"));
    for (const figure of ["RM 1,270", "RM 254", "RM 1,016", "RM 33", "RM 806"])
      expect(lines.getByText(figure)).toBeTruthy();
    expect(lines.getByText("RM 21")).toBeTruthy();
    fireEvent.press(screen.getByTestId("why-close"));
    expect(screen.queryByTestId("why")).toBeNull();
    expect(stateOf("k1:why")).toBe(false);
  });

  test("a first month's reasoning says its first sentence alone; the second follows her situation", () => {
    draw({ ...NOW, firstMonth: true, cutDown: false });
    fireEvent.press(screen.getByTestId("title-info"));
    expect(screen.getByTestId("whyLines").props.accessibilityLabel).not.toMatch(/You've spent/);
    draw({ ...NOW, cutDown: false, pastIt: true, limit: 0, left: 0 });
    fireEvent.press(screen.getByTestId("title-info"));
    expect(screen.getByTestId("whyLines").props.accessibilityLabel).toMatch(
      /You've spent RM 806 so far, past it, so nothing is left until payday\.$/,
    );
  });

  test("this pay month: planned behind the days passed, the forecast ahead, Actual and Forecast", () => {
    draw();
    expect(screen.getByText("Spent each day since payday")).toBeTruthy();
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByText("Payday")).toBeTruthy();
    expect(
      screen.getByLabelText("Spending each day, 25 Oct to 24 Nov, planned RM 33 a day, now RM 21 a day"),
    ).toBeTruthy();
    // Up to the right edge of today's bar, the 22nd of 31 columns 2 apart, square at its end.
    fireEvent(screen.getByTestId("chart-chart"), "layout", { nativeEvent: { layout: { width: 310, height: 110 } } });
    expect(screen.getByTestId("day-zone")).toHaveStyle({ width: ((310 - 30 * 2) / 31) * 22 + 21 * 2 });
    expect(zoneWidth(310, 31, 21)).toBeCloseTo(219.42, 2);
    expect(screen.getByText("Actual")).toBeTruthy();
    expect(screen.getByText("Forecast")).toBeTruthy();
  });

  test("a pay month passed: its own caption, planned across it, and no key in the same room", () => {
    draw();
    setShared("pm", 6);
    expect(screen.getByText("Spent each day in October")).toBeTruthy();
    for (const chart of screen.getAllByTestId("chart-chart"))
      fireEvent(chart, "layout", { nativeEvent: { layout: { width: 310, height: 110 } } });
    expect(screen.getAllByTestId("day-zone").some((z) => StyleSheet.flatten(z.props.style).width === 310)).toBe(true);
    expect(screen.getByTestId("day-legend")).toBeTruthy();
    expect(screen.queryByText("Actual")).toBeNull();
    expect(screen.queryByText("Forecast")).toBeNull();
  });

  test("a pay month ahead: its forecast, captioned, with Forecast alone and nothing planned behind it", () => {
    draw();
    setShared("pm", 8);
    expect(screen.getByText("Forecast for December")).toBeTruthy();
    expect(screen.queryByTestId("day-zone")).toBeNull();
    expect(screen.queryByText("Actual")).toBeNull();
    expect(screen.getByText("Forecast")).toBeTruthy();
  });

  test("a swipe moves the one pay month and clears a picked day", () => {
    draw();
    setShared("calDay", "2026-11-08");
    fireEvent(screen.getByTestId("pager-k1-months"), "layout", {
      nativeEvent: { layout: { width: 300, height: 200 } },
    });
    const scroll = screen.getByTestId("pager-k1-months-scroll");
    fireEvent(scroll, "scrollBeginDrag");
    fireEvent(scroll, "momentumScrollEnd", { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
    expect(stateOf("shared:pm")).toBe(6);
    expect(stateOf("shared:calDay")).toBeNull();
  });

  test("a column's tip says its day and figures: what it spent, and what today and a day ahead may take", () => {
    const tips = { today: "today", actual: "Actual", forecast: "Forecast", later: "To stay on track" };
    expect(columnTip({ date: "2026-11-08", spent: 38, when: "past", limit: 33 }, tips, 21)).toBe("8 Nov\nRM 38");
    expect(columnTip({ date: "2026-11-15", spent: 0, when: "today", limit: 21 }, tips, 21)).toBe(
      "15 Nov, today\nActual RM 0\nForecast RM 21",
    );
    expect(columnTip({ date: "2026-11-20", spent: 0, when: "later", limit: null }, tips, 21)).toBe(
      "20 Nov\nForecast RM 21\nTo stay on track",
    );
  });

  test("the chart's top leaves room above its tallest column, the plan and the forecast, and never drops below RM 60", () => {
    expect(chartMax([10], 20)).toBeCloseTo(63);
    expect(chartMax([10], 100)).toBeCloseTo(168);
    expect(chartMax([200], 33)).toBeCloseTo(210);
    expect(chartMax([10], 33, 80)).toBeCloseTo(100.8);
  });

  describe("on Home", () => {
    const onHome = () => drawCards([{ config: DAILY_SPENDING.config, data: TODAY_DATA }], undefined, true);

    test("the chart draws its current month with no pager of its own: Home is itself a sideways pager", () => {
      onHome();
      expect(screen.queryByTestId(/^pager-/)).toBeNull();
      expect(screen.getByText("Spent each day since payday")).toBeTruthy();
    });

    test("its reasoning opens on Home alone: the app page's card, drawn beneath, keeps its own", () => {
      onHome();
      fireEvent.press(screen.getByTestId("title-info"));
      expect(screen.getByText("Why RM 21 a day")).toBeTruthy();
      expect(stateOf("home:k1:why")).toBe(true);
      expect(stateOf("k1:why")).toBeUndefined();
    });
  });
});

describe("revision 1's chart", () => {
  // Apps set up from revision 1 keep its blocks until the release upgrades them: the dotted line and the picked day.
  const chart = {
    state: {
      dayPm: { type: "period", default: "current", shared: true },
      dayPick: { type: "date", default: null, shared: true },
    },
    values: { now: "money.today", page: "money.payMonth" },
    pages: { by: "payMonth", state: "dayPm", from: "first", to: "current" },
    tree: inCard({
      b: "pager",
      id: "months",
      kids: [
        {
          b: "dayColumns",
          id: "chart",
          days: "$page.days",
          line: "$page.perDay",
          pick: "dayPick",
          caption: "Spent each day since payday",
          tips: { today: "today", empty: "Nothing yet", later: "Still to come" },
        },
      ],
    }),
  };

  test("draws the recommended line, and a picked day as the heading, with a ✕ that clears it", () => {
    drawCard(chart, { ...TODAY_DATA, window: { first: 6, current: 7, last: 7 } });
    expect(screen.getByTestId("chart-line")).toHaveTextContent("RM 33");
    setShared("dayPick", "2026-11-08");
    expect(screen.getByTestId("day-picked")).toHaveTextContent("Sun 8 Nov · RM 38");
    fireEvent.press(screen.getByTestId("day-clear"));
    expect(stateOf("shared:dayPick")).toBeNull();
  });

  test("its tips: today's figure or Nothing yet, and Still to come", () => {
    const tips = { today: "today", empty: "Nothing yet", later: "Still to come" };
    expect(columnTip({ date: "2026-11-15", spent: 0, when: "today", limit: 21 }, tips)).toBe(
      "15 Nov, today\nNothing yet",
    );
    expect(columnTip({ date: "2026-11-15", spent: 4.5, when: "today", limit: 21 }, tips)).toBe(
      "15 Nov, today\nRM 4.50",
    );
    expect(columnTip({ date: "2026-11-20", spent: 0, when: "later", limit: null }, tips)).toBe("20 Nov\nStill to come");
  });
});
