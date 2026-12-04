// Today and Daily spending: what's left today, today's limit beside what was planned (underlined in yellow below plan),
// its reasoning in a sheet in two sentences, and revision 10's chart: the days so far, last month's on the days to come,
// the plan dotted across and the commitments under it.
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { DAILY_SPENDING, TODAY_CARD } from "@storelah/shared/templates/expenses";

import { chartMax, columnTip } from "@/renderer/tree/dayColumns";
import { treeStore } from "@/renderer/tree/store";
import { setAppearance } from "@/ui/appearance";
import { COLORS, DAY_FAINT, FONTS, THEME, YELLOW_9 } from "@/ui/tokens";

import { drawCard, drawCards, inCard, NOW, SLUG, stateOf, TODAY_DATA } from "../../../test-utils/tree-fixture";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const draw = (now: object = NOW, data: object = TODAY_DATA) => drawCard(DAILY_SPENDING.config, { ...data, now });
const setShared = (name: string, value: unknown) =>
  act(() => treeStore(SLUG).getState().setValue(`shared:${name}`, value));

// The scheme is the app's (Settings › Appearance): a test that picks one hands it back.
afterEach(() => act(() => setAppearance("system")));

describe("Today", () => {
  test("what's left today, with no bar and no percentage", () => {
    drawCard(TODAY_CARD.config, { ...TODAY_DATA, now: NOW });
    expect(screen.getByTestId("left-figure")).toHaveTextContent("RM 12.45");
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
    expect(screen.getByTestId("rate-figure")).toHaveTextContent("RM 22");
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
    // The board's "Why RM 22 a day", word for word.
    expect(screen.getByText("Why RM 22 a day")).toBeTruthy();
    expect(screen.getByTestId("whyLines").props.accessibilityLabel).toBe(
      "Your balance after commitments is RM 1,270 and you save RM 254 of it, so you can spend RM 1,016 this month, or RM 33 a day. " +
        "You've spent RM 796.50 before today, so cut down to RM 22 a day to stay on track, and today's RM 9.50 leaves RM 12.45.",
    );
    // Each figure in its own chip, the full stop kept right after the last.
    const lines = within(screen.getByTestId("whyLines"));
    for (const figure of ["RM 1,270", "RM 254", "RM 1,016", "RM 33", "RM 796.50", "RM 22", "RM 9.50"])
      expect(lines.getByText(figure)).toBeTruthy();
    expect(lines.getByText("RM 12.45")).toBeTruthy();
    // Round 51: "smaller and bolder", 18/30 Bold, the words and the chips alike; chips 26 tall, 7 at the sides, corners 8.
    const type = { fontFamily: FONTS.bold, fontSize: 18, lineHeight: 30, letterSpacing: -0.2 };
    expect(lines.getByText("Your")).toHaveStyle(type);
    expect(lines.getByText("RM 1,270")).toHaveStyle(type);
    expect(lines.getAllByTestId("whyLines-chip")[0]).toHaveStyle({ height: 26, paddingHorizontal: 7, borderRadius: 8 });
    fireEvent.press(screen.getByTestId("why-close"));
    expect(screen.queryByTestId("why")).toBeNull();
    expect(stateOf("k1:why")).toBe(false);
  });

  test("a first month's reasoning says its first sentence alone; the second follows her situation", () => {
    draw({ ...NOW, firstMonth: true, cutDown: false });
    fireEvent.press(screen.getByTestId("title-info"));
    expect(screen.getByTestId("whyLines").props.accessibilityLabel).not.toMatch(/You've spent/);
    draw({
      ...NOW,
      cutDown: false,
      pastIt: true,
      limit: 0,
      left: 0,
      spentBefore: 806,
      spentToday: 0,
      hasSpentToday: false,
    });
    fireEvent.press(screen.getByTestId("title-info"));
    expect(screen.getByTestId("whyLines").props.accessibilityLabel).toMatch(
      /You've spent RM 806 so far, past it, so nothing is left until payday\.$/,
    );
  });

  /** November with last month's spend on two days to come (16 Nov against 17 Oct) and Rent leaving on 1 Nov. */
  const withLast = () => {
    const nov = TODAY_DATA.pages["7"].page;
    const days = (nov.days as { date: string; items: unknown[] }[]).map((d) =>
      d.date === "2026-11-16"
        ? { ...d, last: 12, lastDate: "2026-10-17" }
        : d.date === "2026-11-01"
          ? { ...d, items: [{ type: "out", what: "Rent", amount: 750, expected: false, id: "c1", day: 1 }] }
          : d,
    );
    return { ...TODAY_DATA, pages: { ...TODAY_DATA.pages, "7": { ...TODAY_DATA.pages["7"], page: { ...nov, days } } } };
  };

  test("below plan the figure is underlined in yellow; past it red, with no underline; on track neither", () => {
    draw();
    expect(screen.getByTestId("rate-warn")).toHaveStyle({ backgroundColor: YELLOW_9, height: 4 });
    expect(screen.getByTestId("rate-figure")).toHaveStyle({ color: COLORS.ink, fontSize: 34, lineHeight: 40 });
    draw({ ...NOW, limit: 0, pastIt: true, cutDown: false });
    expect(screen.queryByTestId("rate-warn")).toBeNull();
    draw({ ...NOW, limit: 33, cutDown: false, onTrack: true });
    expect(screen.queryByTestId("rate-warn")).toBeNull();
  });

  test("this pay month: spent bars, last month's hatched on the days to come, the plan dotted, commitments as dots", () => {
    draw(NOW, withLast());
    expect(screen.getByText("Spent each day since payday")).toBeTruthy();
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByText("Payday")).toBeTruthy();
    expect(screen.getByLabelText("Spending each day, 25 Oct to 24 Nov, planned RM 33 a day")).toBeTruthy();
    expect(screen.getByTestId("chart-plan")).toBeTruthy();
    // One day to come with last month's spend; the others draw nothing at all, no stub.
    expect(screen.getAllByTestId("day-last-bar")).toHaveLength(1);
    expect(screen.getAllByTestId("day-commit")).toHaveLength(1);
    expect(screen.getByLabelText("Rent, RM 750, 1 Nov")).toBeTruthy();
    for (const word of ["Spent", "Last month", "Plan a day", "Commitment"]) expect(screen.getByText(word)).toBeTruthy();
    // No sentence under the chart, and revision 9's zone and Actual / Forecast are gone.
    expect(screen.queryByTestId("day-zone")).toBeNull();
    expect(screen.queryByText("Forecast")).toBeNull();
  });

  describe.each(["light", "dark"] as const)("the chart in %s (board v103 fcA2)", (scheme) => {
    const strokeOf = (id: string) =>
      screen.getByTestId(id).findAll((n) => typeof n.props.stroke === "string")[0]?.props.stroke as string;

    test("the bars in `--c-spent`, last month's hatched in it, the plan and the commitments in the icons' grey", () => {
      act(() => setAppearance(scheme));
      draw(NOW, withLast());
      const t = THEME[scheme];
      // Expenses' bars keep their cyan (`--b2`) in both; the hatch rings them at 35%.
      expect(screen.getByTestId("day-last-bar")).toHaveStyle({ borderColor: `${COLORS.exp2}59` });
      // Its stripes are drawn lines in the same colour, not an SVG pattern (a rotated pattern drew dots on the phone).
      const stripes = screen
        .getByTestId("day-last-bar")
        .findAll((n) => typeof n.props.d === "string" && !!n.props.stroke);
      expect(stripes.map((n) => n.props.stroke)).toContain(`${COLORS.exp2}59`);
      expect(screen.getByTestId("day-last-bar").findAll((n) => n.props.patternTransform !== undefined)).toHaveLength(0);
      expect(strokeOf("chart-plan")).toBe(DAY_FAINT[scheme]);
      expect(screen.getByTestId("day-commit")).toHaveStyle({ backgroundColor: DAY_FAINT[scheme] });
      expect(screen.getByText("Spent each day since payday")).toHaveStyle({ color: t.secondaryText });
      expect(screen.getByText("Payday")).toHaveStyle({ color: t.secondaryText });
      expect(screen.getByText("Today")).toHaveStyle({ color: t.ink.ink });
      expect(screen.getByText("Plan a day")).toHaveStyle({ color: t.secondaryText });
      const spent = screen
        .getByTestId("day-key-spent")
        .findAll((n) => typeof n.type === "string" && StyleSheet.flatten(n.props.style)?.width === 9)[0];
      expect(spent).toHaveStyle({ backgroundColor: COLORS.exp2 });
    });
  });

  test("with no month before, nothing shows after today and the key has no Last month", () => {
    draw();
    expect(screen.queryByTestId("day-last-bar")).toBeNull();
    expect(screen.queryByText("Last month")).toBeNull();
    expect(screen.getByTestId("day-key-spent")).toBeTruthy();
  });

  test("a pay month passed: its own caption, its bars and no Last month", () => {
    draw();
    setShared("pm", 6);
    expect(screen.getByText("Spent each day in October")).toBeTruthy();
    expect(screen.queryByText("Last month")).toBeNull();
    expect(screen.getAllByTestId("day-key-spent").length).toBeGreaterThan(0);
  });

  test("a pay month ahead: compared with last month, with no Spent in its key", () => {
    draw();
    setShared("pm", 8);
    expect(screen.getByText("Compared with last month")).toBeTruthy();
  });

  test("the axis gives way to Today: its first date within 16%, Payday within 84%", () => {
    const at = (today: string) => {
      const days = (TODAY_DATA.pages["7"].page.days as { date: string }[]).map((d) => ({
        ...d,
        when: d.date < today ? "past" : d.date === today ? "today" : "later",
      }));
      return {
        ...TODAY_DATA,
        pages: { "7": { ...TODAY_DATA.pages["7"], page: { ...TODAY_DATA.pages["7"].page, days } } },
        window: { first: 7, current: 7, last: 7 },
      };
    };
    draw(NOW, at("2026-10-26"));
    expect(screen.queryByText("25 Oct")).toBeNull();
    expect(screen.getByText("Payday")).toBeTruthy();
    draw(NOW, at("2026-11-23"));
    expect(screen.getByText("25 Oct")).toBeTruthy();
    expect(screen.queryByText("Payday")).toBeNull();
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

  test("a column's tip says its day and what it spent; a day to come, last month's same day", () => {
    const tips = { today: "today", last: "Last month" };
    expect(columnTip({ date: "2026-11-08", spent: 38, when: "past", limit: 33 }, tips)).toBe("8 Nov\nRM 38");
    expect(columnTip({ date: "2026-11-15", spent: 0, when: "today", limit: 21 }, tips)).toBe("15 Nov, today\nRM 0");
    expect(
      columnTip({ date: "2026-11-16", spent: 0, when: "later", limit: null, last: 12, lastDate: "2026-10-17" }, tips),
    ).toBe("16 Nov\nLast month (17 Oct) RM 12");
  });

  test("the chart's top leaves room above its tallest column and the plan, and never drops below RM 60", () => {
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

    test("its reasoning opens on Home alone: the app page's card, drawn beneath, keeps its own", () => {
      onHome();
      fireEvent.press(screen.getByTestId("title-info"));
      expect(screen.getByText("Why RM 22 a day")).toBeTruthy();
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

  test.each(["light", "dark"] as const)(
    "in %s the day picked stands out in `--b1`, which turns pale in dark, its ✕ on the page's colour",
    (scheme) => {
      act(() => setAppearance(scheme));
      drawCard(chart, { ...TODAY_DATA, window: { first: 6, current: 7, last: 7 } });
      setShared("dayPick", "2026-11-08");
      expect(screen.getByTestId("day-picked-bar")).toHaveStyle({
        backgroundColor: scheme === "dark" ? COLORS.exp5 : COLORS.exp1,
      });
      expect(screen.getByTestId("day-picked")).toHaveStyle({ color: THEME[scheme].ink.ink });
      expect(screen.getByTestId("day-clear")).toHaveStyle({ backgroundColor: THEME[scheme].ink.bg });
      expect(screen.getByTestId("chart-line")).toHaveStyle({ backgroundColor: THEME[scheme].ink.surface });
    },
  );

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
