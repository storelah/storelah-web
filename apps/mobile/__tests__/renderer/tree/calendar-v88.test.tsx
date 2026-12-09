// Revision 8's calendars (`poc.html` v88, rounds 59 to 66), drawn from the templates as they are: Expenses' pay month
// as "25 Oct – 24 Nov" on one row with ‹ ›, "Heatmap | Activity" (the Heatmap first), each day filled by what it spent
// over the daily plan or dotted in Activity, its key, the date marks, and a tap on a day opening its sheet (money in
// over "Total salary", the commitments, every thing bought over "Total spent"), which steps aside for an entry's
// preview and comes back; To-do's month as "November", shaded by what's left with its key, and its day sheet in time
// order with its empty words (nothing to add from them, round 88), a tick there saying Done (or why not) over the sheet;
// the week's name alone.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native";
import { StyleSheet, type ViewStyle } from "react-native";

import type { BlocksConfig } from "@storelah/shared/registry/types/blocks";
import { contrast } from "@storelah/shared/theme/palettes";
import { CALENDAR, EXPENSES_V2 } from "@storelah/shared/templates/expenses";
import { previewRecords } from "@storelah/shared/templates/preview-overview";
import { previewBlocks, previewCollection, previewTables } from "@storelah/shared/templates/preview-data";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { MONTH_CARD, TO_DO_SPEC, WEEK_CARD } from "@storelah/shared/templates/todo";
import { limSample, TO_DO_TODAY } from "@storelah/shared/templates/todo-sample";

import { useFlowToast } from "@/features/numbers/FlowToast";
import { useUndo } from "@/features/shell/UndoRing";
import { qk } from "@/lib/api/queries/keys";
import { freeWords } from "@/renderer/tree/listCards";
import { shadeWords } from "@/renderer/tree/monthGrid";
import { dayWords } from "@/renderer/tree/payCalendar";
import { treeStore } from "@/renderer/tree/store";
import { byKey, oneList, SHEET_TICK, timeKey } from "@/renderer/tree/todo";
import type { Collection } from "@/renderer/views";
import { setAppearance } from "@/ui/appearance";
import { COLORS, EXPENSES_CALENDAR, PAGE_DARK_INK, THEME, TICK_FILL, TODO_CALENDAR } from "@/ui/tokens";

import { drawCard, drawCards, monthDays, NOW, SLUG, stateOf, TODAY_DATA } from "../../../test-utils/tree-fixture";

import * as EXPENSES_R7 from "../../../../../packages/shared/test/expenses-r7";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

jest.mock("@/features/record/RowDrawer", () => ({
  EntryDrawer: ({
    table,
    target,
    onClose,
  }: {
    bundle: unknown;
    table: string;
    target: { kind: "row"; id: string } | { kind: "add"; preset?: Record<string, string> };
    onClose: () => void;
  }) => {
    const { Pressable: Press, Text: Words } = jest.requireActual("react-native");
    const what = target.kind === "row" ? target.id : `add ${JSON.stringify(target.preset ?? {})}`;
    return (
      <Press onPress={onClose} testID="entry-drawer-stub">
        <Words>{`${table} ${what}`}</Words>
      </Press>
    );
  },
}));

const SALARY = { type: "in", what: "Salary", amount: 3300, expected: false, id: "r1", salary: true };
const TUTORING = { type: "in", what: "Tutoring", amount: 300, expected: false, id: "r2" };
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
  { "2026-10-26": 10, "2026-11-05": 42, "2026-11-08": 38, "2026-11-10": 20 },
  {
    "2026-10-25": [SALARY],
    "2026-10-30": [SALARY, TUTORING],
    "2026-11-05": [TO_MUM],
    "2026-11-20": [{ ...TO_MUM, expected: true, what: "Myvi" }],
  },
);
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
  page: { ...TODAY_DATA.pages["7"].page, days: NOV, ended: ["SPayLater ended"], perDay: 40 },
  reads: { bought: BOUGHT },
};
const DATA = { ...TODAY_DATA, now: NOW, pages: { ...TODAY_DATA.pages, "7": novPage } };

type Tree = { b: string; kids?: Tree[] } & Record<string, unknown>;
/** The calendar off its grey card, as the board's white page draws it. */
const OFF_CARD = { ...CALENDAR.config, tree: (CALENDAR.config.tree as unknown as Tree).kids![0] };

const draw = (config: object = CALENDAR.config) => drawCard(config as Record<string, unknown>, DATA);
const day = (date: string) => screen.getByTestId(`cal-day-${date}`);
const fillOf = (date: string) => StyleSheet.flatten(day(date).props.style).backgroundColor as string | undefined;
const light = EXPENSES_CALENDAR.light;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("Expenses' calendar", () => {
  test("its head (round 78): Calendar and its ⓘ, which opens the pay month's sheet, with ‹ › on the same row", () => {
    draw();
    expect(screen.getByTestId("head-title")).toHaveTextContent("Calendar");
    expect(StyleSheet.flatten(screen.getByTestId("head-title").props.style)).toMatchObject({
      fontSize: 16,
      lineHeight: 22,
      color: COLORS.ink2,
    });
    // The dates are read out with the ⓘ, not shown.
    expect(screen.queryByTestId("head-month")).toBeNull();
    expect(screen.queryByText("25 Oct – 24 Nov")).toBeNull();
    fireEvent.press(screen.getByLabelText("About this pay month, 25 Oct – 24 Nov"));
    expect(stateOf("shared:info")).toBe(true);
    expect(screen.queryByTestId("head-big")).toBeNull();
    expect(screen.getByLabelText("Earlier pay month")).toBeTruthy();
    fireEvent.press(screen.getByTestId("head-next"));
    expect(stateOf("shared:pm")).toBe(8);
  });

  test("opens on the Heatmap: each day filled by what it spent over the daily plan, its key, no dots", () => {
    draw();
    const hidden = { includeHiddenElements: true };
    expect(within(screen.getByTestId("cal-view-switch")).getByText("Heatmap")).toBeTruthy();
    expect(screen.getByTestId("segment-heat").props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByText("Spent of daily plan:", hidden)).toBeTruthy();
    // Round 78: the steps in percentages of the daily plan; round 80, four of them.
    expect(screen.getByText("< 33%", hidden)).toBeTruthy();
    expect(screen.getByText("33–66%", hidden)).toBeTruthy();
    expect(screen.getByText("66–100%", hidden)).toBeTruthy();
    expect(screen.getByText("> 100%", hidden)).toBeTruthy();
    expect(screen.queryByText("< 50%", hidden)).toBeNull();
    // 10 of 40 is under a third, 20 half, 38 under full, 42 over plan; no spend and days to come have none.
    expect(fillOf("2026-10-26")).toBe(light.heat[0].fill);
    expect(fillOf("2026-11-10")).toBe(light.heat[1].fill);
    expect(fillOf("2026-11-08")).toBe(light.heat[2].fill);
    expect(fillOf("2026-11-05")).toBe(light.heat[3].fill);
    expect(within(day("2026-11-05")).getByText("5")).toHaveStyle({ color: light.heat[3].ink });
    expect(fillOf("2026-11-02")).toBeUndefined();
    expect(screen.getByTestId("cal-day-2026-11-22")).toBeTruthy();
    // Round 83: a filled day's number in 600; a plain one in 500 and the ink, even a day still to come.
    expect(within(day("2026-11-05")).getByText("5")).toHaveStyle({ fontFamily: "Geist-SemiBold" });
    expect(within(day("2026-11-02")).getByText("2")).toHaveStyle({ fontFamily: "Geist-Medium", color: COLORS.ink });
    expect(within(day("2026-11-22")).getByText("22")).toHaveStyle({ fontFamily: "Geist-Medium", color: COLORS.ink });
    expect(screen.queryByText("Money in", hidden)).toBeNull();
    // Under the grid, only what has ended.
    expect(screen.getByText("SPayLater ended")).toBeTruthy();
  });

  test("Activity: no fills, a dot for each of money in, commitments and spending, and their key", () => {
    draw();
    fireEvent.press(screen.getByTestId("segment-act"));
    expect(stateOf("k1:calView")).toBe("act");
    const hidden = { includeHiddenElements: true };
    expect(screen.getByText("Money in", hidden)).toBeTruthy();
    expect(screen.getByText("Commitments", hidden)).toBeTruthy();
    expect(screen.queryByText("Spent of daily plan:", hidden)).toBeNull();
    expect(fillOf("2026-11-05")).toBeUndefined();
    // Every number in 500, a day still to come in the quiet grey.
    expect(within(day("2026-11-05")).getByText("5")).toHaveStyle({ fontFamily: "Geist-Medium" });
    expect(within(day("2026-11-22")).getByText("22")).toHaveStyle({ color: THEME.light.secondaryText });
    // 5 November: a commitment and spending, in that order.
    const dots = screen
      .getByTestId("cal-day-2026-11-05")
      .findAll((n) => typeof n.type === "string" && StyleSheet.flatten(n.props.style)?.width === 6);
    expect(dots.map((n) => StyleSheet.flatten(n.props.style).backgroundColor)).toEqual([
      light.dots.commit,
      light.dots.spend,
    ]);
  });

  test("today is its number in 600 over a 2 pt underline; the day tapped sits on the 30 pt grey square, radius 10 (round 97)", () => {
    draw(OFF_CARD);
    expect(within(day("2026-11-15")).getByText("15")).toHaveStyle({ fontFamily: "Geist-SemiBold", color: COLORS.ink });
    expect(screen.getByTestId("cal-day-2026-11-15-today")).toHaveStyle({ height: 2, backgroundColor: COLORS.ink });
    expect(within(day("2026-11-02")).getByText("2")).toHaveStyle({ fontFamily: "Geist-Medium" });
    // Nothing tapped: no disc. A tap opens the day's sheet and puts that day on the soft grey disc, its number in ink.
    expect(screen.queryByTestId(/-picked$/)).toBeNull();
    fireEvent.press(day("2026-11-05"));
    expect(screen.getByTestId("cal-day-2026-11-05-picked")).toHaveStyle({
      width: 30,
      height: 30,
      borderRadius: 10,
      backgroundColor: COLORS.surface,
    });
    expect(within(day("2026-11-05")).getByText("5")).toHaveStyle({ color: COLORS.ink });
    expect(day("2026-11-05")).toBeSelected();
    expect(screen.getAllByTestId(/-picked$/)).toHaveLength(1);
  });

  test("on a filled cell, today's underline takes the step's own ink, as its number does", () => {
    const spentToday = NOV.map((d) => (d.date === "2026-11-15" ? { ...d, spent: 30 } : d));
    drawCard(OFF_CARD as Record<string, unknown>, {
      ...DATA,
      pages: { ...DATA.pages, "7": { ...novPage, page: { ...novPage.page, days: spentToday } } },
    });
    const ink = light.heat.find((h) => h.fill === fillOf("2026-11-15"))?.ink;
    expect(ink).toBeDefined();
    expect(within(day("2026-11-15")).getByText("15")).toHaveStyle({ color: ink, fontFamily: "Geist-SemiBold" });
    expect(screen.getByTestId("cal-day-2026-11-15-today")).toHaveStyle({ backgroundColor: ink });
  });

  test("each day says itself; only days that have come, or have something on them, are buttons", () => {
    draw();
    expect(
      screen.getByLabelText("Thursday 5 November: minus RM 300 To Mum, spent RM 42, 105% of the daily plan"),
    ).toBeTruthy();
    // The salary said until the eye hides it (round 87).
    expect(screen.getByLabelText("Sunday 25 October: plus RM 3,300 Salary")).toBeTruthy();
    act(() => treeStore(SLUG).getState().setValue("shared:showIncome", false));
    expect(screen.getByLabelText("Sunday 25 October: Salary, amount hidden")).toBeTruthy();
    expect(day("2026-11-15").props.accessibilityLabel).toBe("Sunday 15 November, today");
    expect(day("2026-11-20").props.accessibilityRole).toBe("button");
    expect(day("2026-11-22").props.accessibilityRole).toBeUndefined();
  });

  test("a tap opens the day's sheet: its commitments and every thing bought, each card over its ● total", () => {
    draw();
    fireEvent.press(day("2026-11-05"));
    const sheet = within(screen.getByTestId("exp-day-sheet"));
    expect(sheet.getByText("Thursday")).toBeTruthy();
    expect(sheet.getByText("5 November")).toBeTruthy();
    expect(sheet.queryByText(/5th/)).toBeNull();
    expect(sheet.getByText("To Mum")).toBeTruthy();
    expect(screen.getByTestId("day-commitments-total")).toHaveTextContent("Total commitmentsRM 300");
    expect(screen.getByTestId("day-spent-row-e1")).toHaveTextContent("GrabFood McD  FoodRM 32.00");
    expect(screen.getByTestId("day-spent-total")).toHaveTextContent("Total spentRM 42");
    // The ● is a 6 pt dot in the spend colour, 8 before the words.
    const dot = screen
      .getByTestId("day-spent-total")
      .findAll((n) => typeof n.type === "string" && StyleSheet.flatten(n.props.style)?.width === 6)[0];
    expect(dot).toHaveStyle({ backgroundColor: light.dots.spend, borderRadius: 3 });
    // A commitment opens its details in place.
    fireEvent.press(screen.getByTestId("day-item-To Mum"));
    expect(screen.getByTestId("day-item-To Mum-more")).toHaveTextContent(/Every 5th/);
    // Close: the sheet goes, the day stays picked.
    fireEvent.press(screen.getByTestId("exp-day-sheet-close"));
    expect(screen.queryByTestId("exp-day-sheet")).toBeNull();
    expect(stateOf("shared:calDay")).toBe("2026-11-05");
    expect(screen.queryByTestId("cal-day-2026-11-05-focus")).toBeNull();
    // A tap on it again opens it again.
    fireEvent.press(day("2026-11-05"));
    expect(screen.getByTestId("exp-day-sheet")).toBeTruthy();
  });

  test("a thing bought opens its preview in place of the sheet, and closing it comes back to the sheet", () => {
    const { client } = draw();
    act(() => client.setQueryData(qk.app(SLUG), { collections: [] }));
    fireEvent.press(day("2026-11-05"));
    fireEvent.press(screen.getByTestId("day-spent-row-e2"));
    act(() => jest.runOnlyPendingTimers());
    expect(screen.getByTestId("entry-drawer-stub")).toHaveTextContent("expenses e2");
    expect(screen.queryByTestId("exp-day-sheet")).toBeNull();
    fireEvent.press(screen.getByTestId("entry-drawer-stub"));
    expect(screen.queryByTestId("entry-drawer-stub")).toBeNull();
    expect(screen.getByTestId("exp-day-sheet")).toBeTruthy();
  });

  // Round 87: shown until the eye hides it.
  test("money in: Total salary when every row is the salary, else Total money in; shown until the eye hides it", () => {
    draw();
    fireEvent.press(day("2026-10-25"));
    expect(screen.getByTestId("day-money-in-total")).toHaveTextContent("Total salaryRM 3,300");
    expect(screen.getByTestId("day-item-Salary")).toHaveTextContent("SalaryRM 3,300");
    expect(screen.queryAllByLabelText("Amount hidden")).toHaveLength(0);
    fireEvent.press(screen.getByTestId("exp-day-sheet-close"));
    fireEvent.press(day("2026-10-30"));
    expect(screen.getByTestId("day-money-in-total")).toHaveTextContent("Total money inRM 3,600");
    act(() => treeStore(SLUG).getState().setValue("shared:showIncome", false));
    expect(screen.getByTestId("day-money-in-total")).toHaveTextContent(/^Total money inRM/);
    expect(screen.getByTestId("day-money-in-total")).not.toHaveTextContent(/3,600/);
    expect(screen.getByTestId("day-item-Salary")).not.toHaveTextContent(/3,300/);
    expect(screen.getAllByLabelText("Amount hidden").length).toBeGreaterThan(0);
  });

  test("an app in Singapore dollars: each day's words, the sheet's totals and its covered money in (round 64)", () => {
    const { client } = draw();
    act(() => {
      client.setQueryData(qk.money(SLUG), { facts: { state: { currency: "SGD" } } });
      jest.runOnlyPendingTimers();
    });
    expect(
      screen.getByLabelText("Thursday 5 November: minus S$300 To Mum, spent S$42, 105% of the daily plan"),
    ).toBeTruthy();
    fireEvent.press(day("2026-11-05"));
    expect(screen.getByTestId("day-commitments-total")).toHaveTextContent("Total commitmentsS$300");
    expect(screen.getByTestId("day-spent-total")).toHaveTextContent("Total spentS$42");
    fireEvent.press(screen.getByTestId("exp-day-sheet-close"));
    fireEvent.press(day("2026-10-25"));
    expect(screen.getByTestId("day-money-in-total")).toHaveTextContent("Total salaryS$3,300");
    expect(screen.getByTestId("day-item-Salary")).toHaveTextContent("SalaryS$3,300");
    // Covered, the prefix is the app's too.
    act(() => treeStore(SLUG).getState().setValue("shared:showIncome", false));
    expect(screen.getByTestId("day-money-in-total")).toHaveTextContent(/^Total salaryS\$/);
    expect(screen.getByTestId("day-money-in")).not.toHaveTextContent(/RM|3,300/);
  });

  test("an empty day is the empty state (round 75b): No spending, today's Nothing spent yet, nothing to add (round 88); a day to come has only what's on it", () => {
    // Spending as the app holds it, with its date, which the add drawer sets.
    const spending = {
      ...previewCollection(EXPENSES_V2.collections.find((c) => c.key === "expenses")!),
      createdAt: "",
    };
    drawCards([
      { config: CALENDAR.config as Record<string, unknown>, data: DATA, table: spending as unknown as Collection },
    ]);
    fireEvent.press(day("2026-11-02"));
    // Round 93 (board v120 calDayBody): a day gone with nothing at all says "No spending".
    expect(screen.getByTestId("day-nothing-title")).toHaveTextContent("No spending");
    expect(screen.queryByTestId("day-nothing-action")).toBeNull();
    fireEvent.press(day("2026-11-15"));
    expect(within(screen.getByTestId("exp-day-sheet")).getByText("Today")).toBeTruthy();
    expect(screen.getByTestId("day-nothing-title")).toHaveTextContent("Nothing spent yet");
    expect(screen.queryByTestId("day-nothing-action")).toBeNull();
    // 24 above and below, as in any card or list (round 87).
    expect(StyleSheet.flatten(screen.getByTestId("day-nothing").props.style)).toMatchObject({ paddingVertical: 24 });
    expect(StyleSheet.flatten(screen.getByTestId("day-nothing").props.style).paddingTop).toBeUndefined();
    fireEvent.press(screen.getByTestId("exp-day-sheet-close"));
    fireEvent.press(day("2026-11-20"));
    expect(screen.queryByTestId("day-nothing")).toBeNull();
    expect(screen.getByTestId("day-item-Myvi")).toHaveTextContent(/Expected/);
  });

  test("a swipe to another pay month clears the pick, and the sheet with it", () => {
    draw();
    fireEvent.press(day("2026-11-05"));
    fireEvent(screen.getByTestId("pager-k1-months"), "layout", {
      nativeEvent: { layout: { width: 300, height: 400 } },
    });
    const scroll = screen.getByTestId("pager-k1-months-scroll");
    fireEvent(scroll, "scrollBeginDrag");
    fireEvent(scroll, "momentumScrollEnd", { nativeEvent: { contentOffset: { x: 600, y: 0 } } });
    expect(stateOf("shared:calDay")).toBeNull();
    expect(screen.queryByTestId("exp-day-sheet")).toBeNull();
  });

  test("revision 7's card still draws: the date large, the signs' key, the day inline", () => {
    drawCard(EXPENSES_R7.CALENDAR.config as unknown as Record<string, unknown>, DATA);
    expect(screen.getByTestId("head-big")).toHaveTextContent("15");
    fireEvent.press(screen.getByTestId("date-2026-11-05"));
    expect(screen.getByTestId("day")).toBeTruthy();
    expect(screen.queryByTestId("exp-day-sheet")).toBeNull();
  });
});

describe("the calendars' rules", () => {
  test("a day's words, with no plan to measure by", () => {
    const d = { date: "2026-11-05", spent: 16, when: "past" as const, limit: 33, items: [] };
    expect(dayWords(d, false, 22)).toBe("Thursday 5 November: spent RM 16, 73% of the daily plan");
    expect(dayWords(d, false, 0)).toBe("Thursday 5 November: spent RM 16, over the daily plan");
  });

  test("To-do's words: a date's label, its free day, and the sheet's order", () => {
    expect(shadeWords("2026-11-13", false, 2, true)).toBe("Friday 13 November: 2 to-dos left");
    expect(shadeWords("2026-11-15", true, 1, true)).toBe("Sunday 15 November, today: 1 to-do left");
    expect(shadeWords("2026-11-12", false, 0, true)).toBe("Thursday 12 November: all done");
    const free = {
      today: "You're free today",
      tomorrow: "You're free tomorrow",
      later: "You're free",
      past: "Nothing was due",
    };
    expect(freeWords("2026-11-15", "2026-11-15", free)).toBe("You're free today");
    expect(freeWords("2026-11-16", "2026-11-15", free)).toBe("You're free tomorrow");
    expect(freeWords("2026-11-20", "2026-11-15", free)).toBe("You're free");
    expect(freeWords("2026-11-10", "2026-11-15", free)).toBe("Nothing was due");
    // Under the week's strip (not its sheet) a later or a past day is said by name (board v103 tdFree); a spec from
    // before revision 10's `laterOn` and `pastOn` keeps the plain words there too.
    const named = { ...free, laterOn: "Nothing on {item.day}", pastOn: "Nothing was due on {item.day}" };
    expect(freeWords("2026-11-20", "2026-11-15", named, false)).toBe("Nothing on Fri 20 Nov");
    expect(freeWords("2026-11-10", "2026-11-15", named, false)).toBe("Nothing was due on Tue 10 Nov");
    expect(freeWords("2026-11-16", "2026-11-15", named, false)).toBe("You're free tomorrow");
    expect(freeWords("2026-11-15", "2026-11-15", named, false)).toBe("You're free today");
    expect(freeWords("2026-11-20", "2026-11-15", named)).toBe("You're free");
    expect(freeWords("2026-11-10", "2026-11-15", named)).toBe("Nothing was due");
    expect(freeWords("2026-11-20", "2026-11-15", free, false)).toBe("You're free");
    const r = (id: string, time?: string) => ({ id, data: time ? { time } : {} });
    const list = (label: string) => ({ label, days: `$read.${label}`, tone: label });
    const days = [
      { list: list("work"), rows: [r("w-untimed"), r("w-20", "20:00")], count: 2 },
      { list: list("personal"), rows: [r("p-untimed"), r("p-09", "09:30")], count: 5 },
    ];
    expect(oneList(days, "time").map((x) => `${x.list.label} ${x.row.id}`)).toEqual([
      "personal p-09",
      "work w-20",
      "work w-untimed",
      "personal p-untimed",
    ]);
    // With no time field, each list's own order.
    expect(oneList(days, undefined).map((x) => x.row.id)).toEqual(["w-untimed", "w-20", "p-untimed", "p-09"]);
    expect(timeKey(r("x", ""), "time")).toBe("~");
    expect(byKey(["b", "a2", "c", "a1"], (k) => k.slice(0, 1))).toEqual(["a2", "a1", "b", "c"]);
  });
});

// ---- To-do -------------------------------------------------------------------------------------------------------------

const mockApiFetch = jest.fn(async (path: string, _init?: RequestInit): Promise<unknown> =>
  path === `/api/apps/${SLUG}` ? { collections: [WORK, wire("personal")] } : { ok: true },
);
jest.mock("@/lib/api/client", () => ({
  ...jest.requireActual("@/lib/api/client"),
  apiFetch: (path: string, init?: RequestInit) => mockApiFetch(path, init),
}));
/** What each tick sent: the entry and its change. */
const patches = () =>
  mockApiFetch.mock.calls
    .filter(([, init]) => init?.method === "PATCH")
    .map(([path, init]) => ({ path, body: JSON.parse(String(init!.body)) as unknown }));

const lim = limSample(TO_DO_TODAY);
const spec: TemplateSpec = {
  ...TO_DO_SPEC,
  preview: {
    today: TO_DO_TODAY,
    records: { work: lim.work.rows, personal: lim.personal.rows },
    added: { work: lim.work.added, personal: lim.personal.added },
  },
};
const tables = previewTables(spec, previewRecords(spec, TO_DO_TODAY), TO_DO_TODAY);
const wire = (key: string) => ({ ...previewCollection(spec.collections.find((c) => c.key === key)!), createdAt: "" });
const WORK = wire("work") as unknown as Collection;
const blocks = (config: object) =>
  previewBlocks(tables.get("work")!, config as unknown as BlocksConfig, TO_DO_TODAY, tables) as unknown as Record<
    string,
    unknown
  >;
const drawTodo = (card: { config: object }) =>
  drawCards([{ config: card.config as Record<string, unknown>, data: blocks(card.config), table: WORK }]);
const date = (d: string) => screen.getByTestId(`date-${d}`);
const todo = TODO_CALENDAR.light;

type Node = ReturnType<typeof screen.getByTestId>;
const styleOf = (style: unknown): ViewStyle => StyleSheet.flatten(style as ViewStyle) ?? {};
const padLeft = (s: ViewStyle) => Number(s.paddingLeft ?? s.paddingHorizontal ?? s.padding ?? 0);
const marginLeft = (s: ViewStyle) => Number(s.marginLeft ?? s.marginHorizontal ?? s.margin ?? 0);
const hostParent = (n: Node): Node | null => {
  let p = n.parent;
  while (p && typeof p.type !== "string") p = p.parent;
  return p;
};
/**
 * Where `node`'s left edge sits in each view that clips it, out to `scroll` (a scroll always clips), the scroll last:
 * React Native drops a touch outside a clipping view, so a target whose edge is below 0 in any of them is cut short.
 * Each view on the way is its parent's first child or in a column, so its left inset and margin say where it is.
 */
function leftInClips(node: Node, scroll: Node): number[] {
  const at: number[] = [];
  let x = marginLeft(styleOf(node.props.style));
  for (let p = hostParent(node); p && p !== scroll; p = hostParent(p)) {
    const s = styleOf(p.props.style);
    x += padLeft(s);
    if (s.overflow === "hidden") at.push(x);
    x += marginLeft(s);
  }
  at.push(x + padLeft(styleOf(scroll.props.contentContainerStyle)));
  return at;
}

describe("To-do's month", () => {
  beforeEach(() => {
    mockApiFetch.mockClear();
    useFlowToast.getState().clear();
    useUndo.setState({ offer: null, told: false });
  });

  test("its name on one row with ‹ ›, no key in the head, and no badges", () => {
    drawTodo(MONTH_CARD);
    expect(screen.getByTestId("head-month")).toHaveTextContent(/^November$/);
    expect(screen.getByLabelText("Earlier month")).toBeTruthy();
    expect(screen.queryByText("Work", { includeHiddenElements: true })).toBeNull();
    expect(within(date("2026-11-15")).queryByText("2")).toBeNull();
  });

  test("each date shaded by how many are left, its number in the step's ink, and the key under the grid", () => {
    drawTodo(MONTH_CARD);
    const hidden = { includeHiddenElements: true };
    expect(screen.getByText("To-dos", hidden)).toBeTruthy();
    expect(screen.getByText("5+", hidden)).toBeTruthy();
    // 15 November: 4 left; 16 November: 3; 12 November: all done, no shade.
    expect(StyleSheet.flatten(date("2026-11-15").props.style).backgroundColor).toBe(todo.shade[3].fill);
    expect(StyleSheet.flatten(date("2026-11-16").props.style).backgroundColor).toBe(todo.shade[2].fill);
    expect(StyleSheet.flatten(date("2026-11-12").props.style).backgroundColor).toBeUndefined();
    expect(screen.getByLabelText("Monday 16 November: 3 to-dos left")).toBeTruthy();
    expect(screen.getByLabelText("Thursday 12 November: all done")).toBeTruthy();
  });

  test("a tap opens the day's sheet: one list in time order, a tick, and closing keeps the date marked", () => {
    drawTodo(MONTH_CARD);
    fireEvent.press(date("2026-11-16"));
    const sheet = within(screen.getByTestId("todo-day-sheet"));
    // v88's head: the title 22/28, Close round 10 on the soft grey.
    expect(sheet.getByText("Monday")).toHaveStyle({ fontSize: 22, lineHeight: 28 });
    expect(sheet.getByText("16 November")).toBeTruthy();
    expect(screen.getByTestId("todo-day-sheet-close")).toHaveStyle({
      borderRadius: 10,
      backgroundColor: COLORS.surface,
    });
    expect(screen.getByTestId("todo-day-list")).toBeTruthy();
    fireEvent.press(screen.getByTestId("todo-day-sheet-close"));
    expect(screen.queryByTestId("todo-day-sheet")).toBeNull();
    // Round 93: the day opened stays on the grey disc; today is its number SemiBold over its underline.
    expect(screen.getByTestId("date-2026-11-16-picked")).toHaveStyle({ backgroundColor: COLORS.surface });
    expect(within(date("2026-11-15")).getByText("15")).toHaveStyle({ fontFamily: "Geist-SemiBold" });
    expect(screen.getByTestId("date-2026-11-15-today")).toBeTruthy();
  });

  test("a tick in the sheet offers the undo ring over it, which opens the to-do again", async () => {
    drawTodo(MONTH_CARD);
    fireEvent.press(date("2026-11-16"));
    const sheet = () => within(screen.getByTestId("todo-day-sheet"));
    const [tick] = sheet().getAllByLabelText(/^Mark done: /);
    const what = String(tick.props.accessibilityLabel).slice("Mark done: ".length);
    // The sheet's line: its title 16/22, its ring 20 in a 44 pt target.
    expect(sheet().getByText(what)).toHaveStyle({ fontSize: 16, lineHeight: 22 });
    expect(tick).toHaveStyle({ width: 44, height: 44 });
    fireEvent.press(tick);
    // Over the sheet, 16 above the safe area: no dock stands there.
    const ring = sheet().getByRole("button", { name: "Undo Done" });
    expect(sheet().queryByTestId("flow-toast")).toBeNull();
    expect(StyleSheet.flatten(sheet().getByTestId("undo-ring-place").props.style)).toMatchObject({ left: 16 });
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0].body).toEqual({ data: { done: true }, intent: "tick" });
    fireEvent.press(ring);
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1].body).toEqual({ data: { done: false }, intent: "tick" });
    expect(screen.queryByTestId("undo-ring")).toBeNull();
  });

  test("a tick's whole 44 pt target is inside the sheet's scroll, its ring at the rows' edge as the board has it", () => {
    drawTodo(MONTH_CARD);
    fireEvent.press(date("2026-11-16"));
    const [tick] = within(screen.getByTestId("todo-day-sheet")).getAllByLabelText(/^Mark done: /);
    const scroll = screen.getByTestId("todo-day-sheet-scroll");
    // The board's -12: the target reaches past the row's edge, so the scroll reaches as far into the sheet's gutter.
    expect(tick).toHaveStyle({ width: SHEET_TICK.hit, height: SHEET_TICK.hit, marginLeft: -SHEET_TICK.reach });
    const inClips = leftInClips(tick, scroll);
    for (const x of inClips) expect(x).toBeGreaterThanOrEqual(0);
    // Nothing moved: the ring's left edge is 4 in from the sheet's 16 pt side, as before the scroll reached out
    // (`.tday-body`'s 4, the ring at the row's edge).
    const inScroll = inClips[inClips.length - 1];
    const ring = marginLeft(styleOf(scroll.props.style)) + inScroll + (SHEET_TICK.hit - SHEET_TICK.ring) / 2;
    expect(ring).toBe(4);
  });

  test("a tick refused says why over the sheet", async () => {
    drawTodo(MONTH_CARD);
    fireEvent.press(date("2026-11-16"));
    const sheet = () => within(screen.getByTestId("todo-day-sheet"));
    mockApiFetch.mockImplementationOnce(async () => {
      throw new Error("offline");
    });
    fireEvent.press(sheet().getAllByLabelText(/^Mark done: /)[0]);
    await waitFor(() =>
      expect(sheet().getByTestId("flow-toast")).toHaveTextContent("Check your connection, then try again."),
    );
    expect(sheet().queryByTestId("undo-ring")).toBeNull();
  });

  test("a to-do done in the sheet: its ring in To-do's orange, its title struck through", () => {
    drawTodo(MONTH_CARD);
    fireEvent.press(date("2026-11-12"));
    const [tick] = within(screen.getByTestId("todo-day-sheet")).getAllByLabelText(/^Mark not done: /);
    const ring = tick.findAll((n) => typeof n.type === "string" && StyleSheet.flatten(n.props.style)?.width === 20)[0];
    expect(ring).toHaveStyle({ backgroundColor: TICK_FILL });
    const what = String(tick.props.accessibilityLabel).slice("Mark not done: ".length);
    expect(within(screen.getByTestId("todo-day-sheet")).getByText(what)).toHaveStyle({
      textDecorationLine: "line-through",
    });
  });

  test("a free day says No to-dos, a day ahead and a past day alike (round 93), with nothing to add (round 88)", () => {
    const { client } = drawTodo(MONTH_CARD);
    act(() => client.setQueryData(qk.app(SLUG), { collections: [{ ...WORK, recordCount: 4 }, wire("personal")] }));
    fireEvent.press(date("2026-11-25"));
    expect(within(screen.getByTestId("todo-day-sheet")).getByText("No to-dos")).toBeTruthy();
    expect(screen.queryByTestId("todo-day-free-action")).toBeNull();
    fireEvent.press(screen.getByTestId("todo-day-sheet-close"));
    fireEvent.press(date("2026-11-02"));
    expect(within(screen.getByTestId("todo-day-sheet")).getByText("No to-dos")).toBeTruthy();
    expect(screen.queryByTestId("todo-day-free-action")).toBeNull();
  });
});

describe("To-do with no to-dos at all", () => {
  test("every day says Nothing to do yet (rounds 75b and 93), with nothing to add (round 88)", () => {
    const { client } = drawTodo(MONTH_CARD);
    act(() =>
      client.setQueryData(qk.app(SLUG), {
        collections: [
          { ...WORK, recordCount: 0 },
          { ...wire("personal"), recordCount: 0 },
        ],
      }),
    );
    fireEvent.press(date("2026-11-25"));
    expect(screen.getByTestId("todo-day-free-title")).toHaveTextContent("Nothing to do yet");
    expect(screen.queryByTestId("todo-day-free-action")).toBeNull();
    fireEvent.press(screen.getByTestId("todo-day-sheet-close"));
    fireEvent.press(date("2026-11-02"));
    expect(screen.getByTestId("todo-day-free-title")).toHaveTextContent("Nothing to do yet");
    expect(screen.queryByTestId("todo-day-free-action")).toBeNull();
  });
});

// Round 80's four steps (the founder: "Maybe have 3 shades of blue before hitting red"), in round 85's colours (board
// v110 `--hm1` to `--hm4`): the template's blues, deeper as more is spent, then the over-plan red, each number at 4.5:1
// or more on its fill. Round 87: light's deepest is Spending breakdown's navy.
describe("the Heatmap's four steps (rounds 85 and 87), in light and dark", () => {
  afterEach(() => act(() => setAppearance("system")));
  const BOARD = {
    light: ["#caf0f8", "#90e0ef", "#03045e", "#dc2626"],
    dark: ["#90e0ef", "#00b4d8", "#0077b6", "#dc2626"],
  } as const;
  const INKS = {
    light: ["#0a0a0a", "#0a0a0a", "#ffffff", "#ffffff"],
    dark: ["#121214", "#121214", "#ffffff", "#ffffff"],
  } as const;
  // 20%, 50%, 80% and 120% of the RM 40 a day plan, on four days that have come.
  const SPENT = { "2026-11-02": 8, "2026-11-03": 20, "2026-11-04": 32, "2026-11-06": 48 };
  const drawSteps = () =>
    drawCard(CALENDAR.config as unknown as Record<string, unknown>, {
      ...DATA,
      pages: {
        ...DATA.pages,
        "7": { ...novPage, page: { ...novPage.page, days: monthDays("2026-10-25", 31, "2026-11-15", SPENT, {}) } },
      },
    });

  test.each(["light", "dark"] as const)("20%, 50%, 80% and 120% of the plan take steps 1 to 4 in %s", (scheme) => {
    act(() => setAppearance(scheme));
    const ink = EXPENSES_CALENDAR[scheme];
    expect(ink.heat.map((h) => h.fill)).toEqual(BOARD[scheme]);
    expect(ink.heat.map((h) => h.ink)).toEqual(INKS[scheme]);
    drawSteps();
    Object.keys(SPENT).forEach((date, i) => {
      expect(fillOf(date)).toBe(ink.heat[i].fill);
      expect(within(day(date)).getByText(String(Number(date.slice(8))))).toHaveStyle({
        color: ink.heat[i].ink,
        fontFamily: "Geist-SemiBold",
      });
    });
    // Empty days stay unshaded.
    expect(fillOf("2026-11-05")).toBeUndefined();
    // The key: four swatches in the same steps, in order, with their percentages.
    const key = screen.getByTestId("grid-key-heat");
    expect(key.props.accessibilityLabel).toBe("Spent of daily plan: < 33%, 33–66%, 66–100%, > 100%");
    const swatches = key
      .findAll((n) => typeof n.type === "string" && StyleSheet.flatten(n.props.style)?.width === 10)
      .map((n) => StyleSheet.flatten(n.props.style).backgroundColor);
    expect(swatches).toEqual(BOARD[scheme]);
    // As the board: the lead on its own line, the four steps under it, so "> 100%" never wraps alone.
    expect(within(key).getByText("Spent of daily plan:")).toHaveStyle({ flexBasis: "100%" });
  });

  test.each(["light", "dark"] as const)("each step's number passes 4.5:1 on its fill in %s", (scheme) => {
    for (const { fill, ink } of EXPENSES_CALENDAR[scheme].heat) expect(contrast(fill, ink)).toBeGreaterThanOrEqual(4.5);
  });

  test("the builds' old spec with no percent key keeps its own three steps, its last still red", () => {
    const tree = JSON.parse(JSON.stringify(CALENDAR.config.tree)) as Tree;
    const strip = (n: Tree): void => {
      const heat = n.heat as Record<string, unknown> | undefined;
      if (heat) delete heat.percent;
      n.kids?.forEach(strip);
    };
    strip(tree);
    drawCard({ ...CALENDAR.config, tree } as unknown as Record<string, unknown>, DATA);
    const ink = EXPENSES_CALENDAR.light;
    expect(screen.getByTestId("grid-key-heat").props.accessibilityLabel).toBe(
      "Spent of daily plan: Under half, Half to full, Over plan",
    );
    // Its three words still fit beside the lead, so the lead stays inline.
    expect(within(screen.getByTestId("grid-key-heat")).getByText("Spent of daily plan:")).not.toHaveStyle({
      flexBasis: "100%",
    });
    // 10 of 40 under half, 38 half to full, 42 over plan: red.
    expect(fillOf("2026-10-26")).toBe(ink.heat[0].fill);
    expect(fillOf("2026-11-08")).toBe(ink.heat[1].fill);
    expect(fillOf("2026-11-05")).toBe(ink.heat[3].fill);
  });
});

describe("To-do's week", () => {
  test("its name alone on the arrows' row", () => {
    drawTodo(WEEK_CARD);
    expect(screen.getByTestId("head-month")).toHaveTextContent("This week");
    expect(StyleSheet.flatten(screen.getByTestId("head-month").props.style)).toMatchObject({ fontSize: 14 });
  });
});

describe('in dark (board v103\'s dark `:root`, `[data-look="cyan"]`)', () => {
  beforeEach(() => act(() => setAppearance("dark")));
  afterEach(() => act(() => setAppearance("system")));
  const dark = EXPENSES_CALENDAR.dark;
  const hidden = { includeHiddenElements: true };

  test("Expenses' calendar: its title in ink-2, the heat's dark steps with their inks, the weekdays and key in ink-3", () => {
    draw();
    expect(screen.getByTestId("head-title")).toHaveStyle({ color: PAGE_DARK_INK.ink2 });
    expect(fillOf("2026-10-26")).toBe(dark.heat[0].fill);
    expect(fillOf("2026-11-05")).toBe(dark.heat[3].fill);
    expect(within(day("2026-11-05")).getByText("5")).toHaveStyle({ color: dark.heat[3].ink });
    expect(screen.getAllByText("Mon", hidden)[0]).toHaveStyle({ color: THEME.dark.secondaryText });
    expect(screen.getByText("Spent of daily plan:", hidden)).toHaveStyle({ color: THEME.dark.secondaryText });
    // A day still to come, on the Heatmap in the dark page's ink (round 83).
    expect(within(day("2026-11-22")).getByText("22")).toHaveStyle({ color: PAGE_DARK_INK.ink });
    // ‹ › on the card's grey take the page's colour (`.wk-sw button`), the chevrons its ink.
    expect(screen.getByTestId("head-next")).toHaveStyle({ backgroundColor: PAGE_DARK_INK.bg });
  });

  test("off the card, today is its number over its underline in the dark page's ink, ‹ › on the raised grey", () => {
    draw(OFF_CARD);
    expect(within(day("2026-11-15")).getByText("15")).toHaveStyle({ color: PAGE_DARK_INK.ink });
    expect(screen.getByTestId("cal-day-2026-11-15-today")).toHaveStyle({ backgroundColor: PAGE_DARK_INK.ink });
    expect(screen.getByTestId("head-next")).toHaveStyle({ backgroundColor: PAGE_DARK_INK.surface });
  });

  test("Activity: the dots in their dark colours", () => {
    draw();
    fireEvent.press(screen.getByTestId("segment-act"));
    const dots = screen
      .getByTestId("cal-day-2026-11-05")
      .findAll((n) => typeof n.type === "string" && StyleSheet.flatten(n.props.style)?.width === 6);
    expect(dots.map((n) => StyleSheet.flatten(n.props.style).backgroundColor)).toEqual([
      dark.dots.commit,
      dark.dots.spend,
    ]);
  });

  test("To-do's month: each date in its dark shade, its number in the step's ink", () => {
    drawTodo(MONTH_CARD);
    const shade = TODO_CALENDAR.dark.shade;
    expect(StyleSheet.flatten(date("2026-11-15").props.style).backgroundColor).toBe(shade[3].fill);
    expect(StyleSheet.flatten(date("2026-11-16").props.style).backgroundColor).toBe(shade[2].fill);
    expect(within(date("2026-11-16")).getByText("16")).toHaveStyle({ color: shade[2].ink });
    expect(screen.getByText("To-dos", hidden)).toHaveStyle({ color: THEME.dark.secondaryText });
  });
});
