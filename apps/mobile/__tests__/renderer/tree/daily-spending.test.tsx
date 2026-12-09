// Today and Daily spending: what's left today, today's limit beside what was planned (underlined in yellow below plan),
// its reasoning in a sheet in two sentences, and board v127's chart: the days so far as a line with its shade, the plan
// dotted across, and the commitments paid so far as a small step line under it; no forecast.
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { Line, Path } from "react-native-svg";

import { currentPm } from "@storelah/shared/money/calendar";
import { payMonth } from "@storelah/shared/money/values";
import { DAILY_SPENDING, TODAY_CARD } from "@storelah/shared/templates/expenses";
import { aina } from "@storelah/shared/templates/expenses-sample";

import { chartMax, columnTip, commitmentsPaid } from "@/renderer/tree/dayColumns";
import type { Day } from "@/renderer/tree/days";
import { treeStore } from "@/renderer/tree/store";
import { setAppearance } from "@/ui/appearance";
import { BREAKDOWN, COLORS, DAY_FAINT, FONTS, THEME, YELLOW_9 } from "@/ui/tokens";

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

  /** November with To Mum leaving on payday, Rent on 1 Nov, and Phone on 20 Nov, a day still to come. */
  const out = (what: string, amount: number) => ({ type: "out", what, amount, expected: false, id: what, day: 1 });
  const withCommitments = () => {
    const nov = TODAY_DATA.pages["7"].page;
    const items: Record<string, unknown[]> = {
      "2026-10-25": [out("To Mum", 300)],
      "2026-11-01": [out("Rent", 750)],
      "2026-11-20": [out("Phone", 50)],
    };
    const days = (nov.days as { date: string; items: unknown[] }[]).map((d) =>
      items[d.date] ? { ...d, items: items[d.date] } : d,
    );
    return { ...TODAY_DATA, pages: { ...TODAY_DATA.pages, "7": { ...TODAY_DATA.pages["7"], page: { ...nov, days } } } };
  };
  /** The chart laid out 310 wide, so its lines are drawn. */
  const layOut = () =>
    fireEvent(screen.getByTestId("chart-chart"), "layout", { nativeEvent: { layout: { width: 310, height: 110 } } });

  test("below plan the figure is underlined in yellow; past it red, with no underline; on track neither", () => {
    draw();
    expect(screen.getByTestId("rate-warn")).toHaveStyle({ backgroundColor: YELLOW_9, height: 4 });
    expect(screen.getByTestId("rate-figure")).toHaveStyle({ color: COLORS.ink, fontSize: 34, lineHeight: 40 });
    draw({ ...NOW, limit: 0, pastIt: true, cutDown: false });
    expect(screen.queryByTestId("rate-warn")).toBeNull();
    draw({ ...NOW, limit: 33, cutDown: false, onTrack: true });
    expect(screen.queryByTestId("rate-warn")).toBeNull();
  });

  test("this pay month (board v127): a line up to today with its shade, today's dot, the plan dotted, no forecast", () => {
    draw(NOW, withCommitments());
    layOut();
    expect(screen.getByText("Spent each day since payday")).toBeTruthy();
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByText("Payday")).toBeTruthy();
    expect(screen.getByLabelText("Spending each day, 25 Oct to 24 Nov, planned RM 33 a day")).toBeTruthy();
    expect(screen.getByTestId("chart-plan")).toBeTruthy();
    // One point a day from payday to today (22 of the 31): the line stops at today, its x the day's middle.
    const d = String(screen.getByTestId("chart-spent").props.d);
    expect(d.match(/[ML]/g)).toHaveLength(22);
    expect(d.startsWith("M5.0 ")).toBe(true);
    expect(d.endsWith(`L${((21 + 0.5) * 10).toFixed(1)} 110.0`)).toBe(true);
    // The shade closes the line down to the axis.
    expect(String(screen.getByTestId("chart-area").props.d)).toMatch(/^M5\.0 110L5\.0 .*L215\.0 110Z$/);
    expect(screen.getAllByTestId("day-today-dot")).toHaveLength(1);
    // The days are still the taps: 31 touching columns, none drawn.
    const columns = screen.getByTestId("chart-columns");
    expect(StyleSheet.flatten(columns.props.style)).not.toHaveProperty("gap");
    // No last month, no commitment dots, and only Spent and Plan a day in the key.
    expect(screen.queryByTestId("day-last-bar")).toBeNull();
    expect(screen.queryByTestId("day-commit")).toBeNull();
    for (const gone of ["Last month", "Commitment", "Forecast"]) expect(screen.queryByText(gone)).toBeNull();
    expect(screen.getByText("Spent")).toBeTruthy();
    expect(screen.getByText("Plan a day")).toBeTruthy();
  });

  test("the commitments paid so far: their words, paid of all, and a step line up to today", () => {
    draw(NOW, withCommitments());
    layOut();
    expect(screen.getByTestId("day-paid")).toHaveTextContent("Commitments paid so farRM 1,050 of RM 1,100");
    expect(screen.getByLabelText("Commitments paid so far, RM 1,050 of RM 1,100")).toBeTruthy();
    // A step up on payday (To Mum) and on 1 Nov (Rent), flat on to today; Phone, still to come, isn't on it.
    const paid = String(screen.getByTestId("day-paid-line").props.d);
    expect(paid).toBe(
      `M5.0 36H5.0V${(36 - (300 / 1100) * 36).toFixed(1)}H75.0V${(36 - (1050 / 1100) * 36).toFixed(1)}H215.0`,
    );
    expect(screen.getByTestId("day-paid-area").props.d).toBe(`${paid}V36Z`);
    expect(screen.getAllByTestId("day-paid-step")).toHaveLength(2);
    expect(screen.getByLabelText("Rent, RM 750, 1 Nov")).toBeTruthy();
    expect(screen.getByTestId("day-paid-now")).toBeTruthy();
  });

  test("Aina's commitments: RM 1,980 of RM 2,030 paid by 15 November", () => {
    const facts = aina();
    const pm = currentPm(facts.state, facts.today);
    const days = payMonth(facts, pm).days.map((d) => ({
      ...d,
      spent: d.spent / 100,
      items: d.items.map((i) => ({ ...i, amount: i.amount / 100 })),
    })) as unknown as Day[];
    const { paid, total, steps } = commitmentsPaid(days);
    expect([paid, total]).toEqual([1980, 2030]);
    expect(steps.map((st) => st.item.what)).toEqual(["To Mum", "Rent", "Myvi loan", "PTPTN", "SPayLater"]);
    expect(steps.map((st) => st.sum)).toEqual([300, 1050, 1600, 1800, 1980]);
  });

  test("the commitments' sums: a month passed paid in full, one to come nothing yet, none without commitments", () => {
    const day = (date: string, when: Day["when"], amount?: number): Day => ({
      date,
      spent: 0,
      when,
      limit: when === "later" ? null : 33,
      items: amount ? [{ type: "out", what: "Rent", amount, expected: when === "later" }] : [],
    });
    expect(commitmentsPaid([day("2026-10-01", "past", 750), day("2026-10-02", "past", 50)])).toMatchObject({
      paid: 800,
      total: 800,
      end: 1,
    });
    expect(commitmentsPaid([day("2026-12-01", "later", 750), day("2026-12-02", "later")])).toMatchObject({
      paid: 0,
      total: 750,
      end: -1,
      steps: [],
    });
    expect(commitmentsPaid([day("2026-11-15", "today", 750)])).toMatchObject({ paid: 750, total: 750, end: 0 });
    expect(commitmentsPaid([day("2026-11-15", "today")]).total).toBe(0);
  });

  describe.each(["light", "dark"] as const)("the chart in %s (board v127 fcA2, cmChart)", (scheme) => {
    /** A drawn path's own props (its colours as given, before react-native-svg turns them into numbers). */
    const path = (id: string) => screen.UNSAFE_getAllByType(Path).find((n) => n.props.testID === id)!.props;

    test("the line and its shade in `--c-spent`, the plan in the icons' grey, the commitments in Salary breakdown's grey", () => {
      act(() => setAppearance(scheme));
      draw(NOW, withCommitments());
      layOut();
      const t = THEME[scheme];
      // Expenses' line keeps its cyan (`--b2`) in both, 2 pt, its shade the same at 16%.
      expect(path("chart-spent")).toMatchObject({ stroke: COLORS.exp2, strokeWidth: 2 });
      expect(path("chart-area")).toMatchObject({ fill: COLORS.exp2, fillOpacity: 0.16 });
      // Today's dot: 6 pt in the line's colour, ringed 2 pt in the card's grey.
      expect(screen.getByTestId("day-today-dot")).toHaveStyle({
        width: 10,
        borderWidth: 2,
        borderColor: t.ink.surface,
        backgroundColor: COLORS.exp2,
      });
      const plan = screen.getByTestId("chart-plan").findAll((n) => n.type === Line)[0];
      expect(plan.props.stroke).toBe(DAY_FAINT[scheme]);
      expect(path("day-paid-line")).toMatchObject({ stroke: BREAKDOWN[scheme].commit, strokeWidth: 2 });
      expect(path("day-paid-area")).toMatchObject({ fill: BREAKDOWN[scheme].commit, fillOpacity: 0.16 });
      expect(screen.getByTestId("day-paid-chart")).toHaveStyle({ height: 36, borderBottomColor: t.ink.line });
      expect(screen.getByText("Commitments paid so far")).toHaveStyle({ color: t.secondaryText, fontSize: 13 });
      expect(screen.getByText("RM 1,050 of RM 1,100")).toHaveStyle({ color: t.ink.ink2 });
      expect(screen.getByText("Spent each day since payday")).toHaveStyle({ color: t.secondaryText });
      expect(screen.getByText("Payday")).toHaveStyle({ color: t.secondaryText });
      expect(screen.getByText("Today")).toHaveStyle({ color: t.ink.ink });
      expect(screen.getByText("Plan a day")).toHaveStyle({ color: t.secondaryText });
      const spent = screen.getByTestId("day-key-spent").findAll((n) => n.type === Line)[0];
      expect(spent.props).toMatchObject({ stroke: COLORS.exp2, strokeWidth: 2 });
    });
  });

  test("a pay month passed: its own caption, its line, and its commitments paid", () => {
    draw();
    setShared("pm", 6);
    expect(screen.getByText("Spent each day in October")).toBeTruthy();
    expect(screen.getAllByTestId("day-key-spent").length).toBeGreaterThan(0);
  });

  test("a pay month ahead draws nothing and says so: no line, no Spent in its key, its commitments to pay", () => {
    const dec = TODAY_DATA.pages["8"].page;
    const days = (dec.days as { date: string }[]).map((d) =>
      d.date === "2026-12-01" ? { ...d, items: [out("Rent", 750)] } : d,
    );
    draw(NOW, {
      ...TODAY_DATA,
      pages: { ...TODAY_DATA.pages, "8": { ...TODAY_DATA.pages["8"], page: { ...dec, days } } },
    });
    setShared("pm", 8);
    fireEvent(screen.getAllByTestId("chart-chart").at(-1)!, "layout", {
      nativeEvent: { layout: { width: 300, height: 110 } },
    });
    expect(screen.getAllByText("Nothing spent yet").length).toBeGreaterThan(0);
    expect(screen.queryByText("Compared with last month")).toBeNull();
    const page = screen.getAllByTestId("chart-chart").at(-1)!;
    expect(page.findAll((n) => n.props.testID === "chart-spent")).toHaveLength(0);
    expect(screen.getAllByText("Commitments to pay").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("day-paid-line")).toBeNull();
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

  test("a tap on a day shows its dot while its tip is open (the board's hover)", () => {
    draw();
    layOut();
    fireEvent.press(screen.getByTestId("chart-columns"), { nativeEvent: { locationX: 14 * 10 + 5 } });
    // The tip measures where it goes before it shows; here it's put up as it would be.
    const tip = (text: string | null) =>
      act(() =>
        treeStore(SLUG)
          .getState()
          .setTip(text === null ? null : { text, x: 140, y: 300, width: 10, height: 110 }),
      );
    tip("8 Nov\nRM 38");
    expect(screen.getByTestId("day-tapped-dot")).toHaveStyle({ width: 10, backgroundColor: COLORS.exp2 });
    // Another tip (a commitment's step) takes its dot away, as does the tip closing.
    tip("Rent · RM 750 · 1 Nov");
    expect(screen.queryByTestId("day-tapped-dot")).toBeNull();
    tip(null);
    expect(screen.queryByTestId("day-tapped-dot")).toBeNull();
  });

  test("a column's tip says its day and what it spent; a day before setup, why it has no point; one to come, nothing", () => {
    const tips = { today: "today", before: "Before setup, counted on plan" };
    expect(columnTip({ date: "2026-11-08", spent: 38, when: "past", limit: 33 }, tips)).toBe("8 Nov\nRM 38");
    expect(columnTip({ date: "2026-11-15", spent: 0, when: "today", limit: 21 }, tips)).toBe("15 Nov, today\nRM 0");
    expect(columnTip({ date: "2026-11-02", spent: 0, when: "past", limit: null }, tips)).toBe(
      "2 Nov\nBefore setup, counted on plan",
    );
    expect(columnTip({ date: "2026-11-16", spent: 0, when: "later", limit: null }, tips)).toBeNull();
  });

  test("the chart's top leaves room above its tallest day and the plan, and never drops below RM 60", () => {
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
    "in %s the day picked stands out in `--b1`, which turns pale in dark, with its guide, its ✕ on the page's colour",
    (scheme) => {
      act(() => setAppearance(scheme));
      drawCard(chart, { ...TODAY_DATA, window: { first: 6, current: 7, last: 7 } });
      setShared("dayPick", "2026-11-08");
      // Board v127 (round 95): the picked day's dot, 8 pt ringed in the card's grey, and a 1 pt guide down to the axis.
      const b1 = scheme === "dark" ? COLORS.exp5 : COLORS.exp1;
      expect(screen.getByTestId("day-picked-dot")).toHaveStyle({
        width: 12,
        borderColor: THEME[scheme].ink.surface,
        backgroundColor: b1,
      });
      expect(screen.getByTestId("day-picked-guide")).toHaveStyle({ width: 1, backgroundColor: b1 });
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
