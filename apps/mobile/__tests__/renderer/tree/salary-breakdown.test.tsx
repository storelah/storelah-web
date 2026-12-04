// Salary breakdown, drawn from revision 12's card: the amount shown until its eye hides it (round 87), the bar and tree (board B2) with
// Commitments, To spend (opening to Already spent and Remaining free to spend, its part of the bar splitting in two) and
// To save (board rounds 81b and 82), and no month header of its own: it follows the one pay month, as every card does.
// Revision 10's card (packages/shared/test/expenses-r10.ts), which apps hold until upgraded, still draws Spent by
// category. Spending breakdown's ring, its own card.
import { act, fireEvent, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { Circle } from "react-native-svg";

import {
  CALENDAR,
  DAILY_SPENDING,
  PAY_MONTH,
  SALARY_BREAKDOWN,
  SPENDING_BREAKDOWN,
} from "@storelah/shared/templates/expenses";

import { mixHex } from "@storelah/shared/theme/chart";
import { contrast } from "@storelah/shared/theme/palettes";

import { qk } from "@/lib/api/queries/keys";
import { topCategories } from "@/renderer/tree/breakdown";
import { slices } from "@/renderer/tree/ring";
import { treeStore } from "@/renderer/tree/store";
import { setAppearance, type Scheme } from "@/ui/appearance";
import {
  BREAKDOWN,
  categoryScale,
  COLORS,
  EXPENSES_CATEGORIES_DARK,
  EXPENSES_LOOK,
  lookInk,
  PAGE_DARK_INK,
  THEME,
} from "@/ui/tokens";

import * as R10 from "../../../../../packages/shared/test/expenses-r10";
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
/** Revision 10's split, as the engine sends it: November under way, October finished, December to come. */
const RUNNING = { stillFree: 210, savings: 254, savingsEaten: false };
const FINISHED = { stillFree: 0, savings: 0, savingsEaten: false };
const LATER = { spent: 0, stillFree: 1016, savings: 254, savingsEaten: false };
const withCats = (page: Page, extra: object = {}) => ({ page: { ...page.page, ...extra }, reads: { cats } });
const DATA = {
  ...TODAY_DATA,
  now: NOW,
  pages: {
    // October's commitments were RM 1,850, before SPayLater started.
    "6": withCats(TODAY_DATA.pages["6"], { commitments: 1850, ...FINISHED }),
    "7": withCats(TODAY_DATA.pages["7"], RUNNING),
    "8": withCats(TODAY_DATA.pages["8"], LATER),
  },
};

const draw = (data: unknown = DATA) => drawCards([{ id: "s", config: SALARY_BREAKDOWN.config, data }]);
const drawR10 = (data: unknown = DATA) => drawCards([{ id: "s", config: R10.SALARY_BREAKDOWN.config, data }]);
const setShared = (name: string, value: unknown) =>
  act(() => treeStore(SLUG).getState().setValue(`shared:${name}`, value));

test("the salary starts shown (round 87), and the eye hides and shows it", () => {
  draw();
  expect(screen.getByTestId("income-shown")).toHaveTextContent("RM 3,300");
  expect(screen.queryByLabelText("Amount hidden")).toBeNull();
  fireEvent.press(screen.getByLabelText("Hide the amount"));
  expect(screen.queryByTestId("income-shown")).toBeNull();
  expect(screen.getByLabelText("Amount hidden")).toBeTruthy();
  expect(stateOf("shared:showIncome")).toBe(false);
  fireEvent.press(screen.getByLabelText("Show the amount"));
  expect(screen.getByTestId("income-shown")).toHaveTextContent("RM 3,300");
});

test("an older revision's card, which an app holds until it's upgraded, starts hidden as it did", () => {
  drawR10();
  expect(screen.queryByTestId("income-shown")).toBeNull();
  expect(screen.getByLabelText("Amount hidden")).toBeTruthy();
});

test("an app set up in Singapore dollars writes its card's amounts in them (round 64)", async () => {
  const { client } = draw();
  await act(async () => {
    client.setQueryData(qk.money(SLUG), { facts: { state: { currency: "SGD" } } });
    await new Promise((done) => setTimeout(done, 10));
  });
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
  expect(screen.getByTestId("day-item-Salary")).toHaveTextContent(/RM 3,300/);
  fireEvent.press(screen.getByLabelText("Hide the amount"));
  expect(screen.getByTestId("day-item-Salary")).not.toHaveTextContent(/3,300/);
  jest.useRealTimers();
});

test("the bar: Commitments, To spend as one part and To save, each by size; To spend closed at first", () => {
  draw();
  // 2,030 + To spend (806 spent + 210 still free) + 254 to save = 3,300.
  expect(screen.getByTestId("tree-part-Commitments")).toHaveStyle({ flexGrow: 2030 });
  expect(screen.getByTestId("tree-part-To spend")).toHaveStyle({
    flexGrow: 1016,
    backgroundColor: lookInk(EXPENSES_LOOK, "light").scale[1],
  });
  expect(screen.getByTestId("tree-part-To save")).toHaveStyle({ flexGrow: 254, backgroundColor: BREAKDOWN.light.kept });
  expect(screen.queryByTestId("tree-part-To spend:Already spent")).toBeNull();
  expect(screen.getByLabelText(/^Commitments RM 2,030, To spend RM 1,016, To save RM 254$/)).toBeTruthy();
  expect(screen.getByTestId("tree-To spend-figure")).toHaveTextContent("RM 1,016");
  expect(screen.getByTestId("tree-To spend-toggle").props.accessibilityState).toMatchObject({ expanded: false });
  expect(screen.queryByTestId("tree-To spend-kids")).toBeNull();
  // Spent is one colour: no categories in this card (they are Spending breakdown's).
  expect(screen.queryByTestId(/^tree-part-.*:Food$/)).toBeNull();
  expect(screen.queryByText("Food")).toBeNull();
});

test("To spend adds up its parts, so it is what was spent once spending has eaten into To save", () => {
  draw({
    ...DATA,
    pages: {
      ...DATA.pages,
      "7": withCats(TODAY_DATA.pages["7"], { spent: 1200, stillFree: 0, savings: 70, savingsEaten: true }),
    },
  });
  expect(screen.getByTestId("tree-To spend-figure")).toHaveTextContent("RM 1,200");
  expect(screen.getByTestId("tree-To save-figure")).toHaveTextContent("RM 70 of 254");
  expect(screen.getByTestId("tree-To save-figure")).toHaveStyle({ color: COLORS.over });
  expect(screen.getByTestId("tree-part-To save:gone")).toHaveStyle({ flexGrow: 184, borderStyle: "dashed" });
  fireEvent.press(screen.getByTestId("tree-To spend-toggle"));
  expect(screen.getByTestId("tree-To spend-kids")).toHaveTextContent(
    /Already spentRM 1,200Remaining free to spendRM 0/,
  );
});

test("a finished month: Spent as one part with no rows under it, and Kept over what the plan was", () => {
  draw();
  setShared("pm", 6);
  expect(screen.getAllByTestId("tree-part-Spent")[0]).toHaveStyle({ flexGrow: 806 });
  expect(screen.queryByTestId("tree-Spent-toggle")).toBeNull();
  expect(screen.queryByTestId("tree-To spend")).toBeNull();
  expect(screen.getByTestId("tree-Kept-figure")).toHaveTextContent("RM 464");
  expect(screen.getByText("Plan was RM 254")).toBeTruthy();
});

test("a later month: To spend with no rows to open, and To save", () => {
  draw();
  setShared("pm", 8);
  expect(screen.getByTestId("tree-To spend-figure")).toHaveTextContent("RM 1,016");
  expect(screen.queryByTestId("tree-To spend-toggle")).toBeNull();
  expect(screen.getByTestId("tree-To save-figure")).toHaveTextContent("RM 254");
  expect(screen.queryByTestId("tree-Spent")).toBeNull();
});

test("revision 10's bar: Commitments, Spent in its categories' shades, what is still free and Savings, each by size", () => {
  drawR10();
  // 2,030 + 806 (500 + 206 + 100) + still free 210 + savings 254 = 3,300.
  expect(screen.getByTestId("tree-part-Commitments")).toHaveStyle({
    flexGrow: 2030,
    backgroundColor: BREAKDOWN.light.commit,
  });
  expect(screen.getByTestId("tree-part-Spent:Food")).toHaveStyle({ flexGrow: 500 });
  expect(screen.getByTestId("tree-part-Spent:Transport")).toHaveStyle({ flexGrow: 206 });
  expect(screen.getByTestId("tree-part-Spent:Other")).toHaveStyle({ flexGrow: 100, backgroundColor: COLORS.ink3 });
  expect(screen.getByTestId("tree-part-Still free to spend")).toHaveStyle({ flexGrow: 210, borderWidth: 1.5 });
  expect(screen.getByTestId("tree-part-Savings")).toHaveStyle({ flexGrow: 254, backgroundColor: BREAKDOWN.light.kept });
  expect(
    screen.getByLabelText(/^Commitments RM 2,030, Spent RM 806, Still free to spend RM 210, Savings RM 254$/),
  ).toBeTruthy();
});

describe.each<Scheme>(["light", "dark"])("in %s", (scheme) => {
  afterEach(() => act(() => setAppearance("system")));
  const t = THEME[scheme];
  // Expenses' chart scale in the scheme: turned round in dark (board `[data-look="cyan"]` dark `--b1` to `--b5`); what's
  // still free takes its spending colour.
  const chart = lookInk(EXPENSES_LOOK, scheme).scale;
  // The categories' shades: the chart scale in light, the mid-tones in dark (round 80).
  const scale = categoryScale(EXPENSES_LOOK, scheme);

  test("To spend opened: its two rows with square swatches, and its part of the bar split in two blues", () => {
    act(() => setAppearance(scheme));
    draw();
    // The parent rows keep their dots.
    expect(screen.getByTestId("tree-part-To spend")).toHaveStyle({ backgroundColor: chart[1] });
    fireEvent.press(screen.getByTestId("tree-To spend-toggle"));
    expect(screen.getByTestId("tree-To spend-toggle").props.accessibilityState).toMatchObject({ expanded: true });
    expect(screen.getByTestId("tree-To spend-kids")).toHaveTextContent(
      /Already spentRM 806Remaining free to spendRM 210/,
    );
    expect(screen.queryByTestId("tree-part-To spend")).toBeNull();
    // Already spent in the chart's navy in light (#03045e, round 87), the pale blue in dark (#90e0ef); Remaining in To
    // spend's cyan.
    expect(BREAKDOWN[scheme].used).toBe(scheme === "light" ? "#03045e" : "#90e0ef");
    expect(screen.getByTestId("tree-part-To spend:Already spent")).toHaveStyle({
      flexGrow: 806,
      backgroundColor: BREAKDOWN[scheme].used,
    });
    expect(screen.getByTestId("tree-part-To spend:Remaining free to spend")).toHaveStyle({
      flexGrow: 210,
      backgroundColor: chart[1],
    });
    const swatches = screen
      .getByTestId("tree-To spend-kids")
      .findAll((n) => typeof n.type === "string" && StyleSheet.flatten(n.props.style)?.width === 8)
      .map((n) => StyleSheet.flatten(n.props.style));
    expect(swatches.map((sw) => [sw.backgroundColor, sw.borderRadius])).toEqual([
      [BREAKDOWN[scheme].used, 2],
      [chart[1], 2],
    ]);
    fireEvent.press(screen.getByTestId("tree-To spend-toggle"));
    expect(screen.getByTestId("tree-part-To spend")).toHaveStyle({ flexGrow: 1016 });
  });

  test("To save eaten reads in the scheme's red", () => {
    act(() => setAppearance(scheme));
    draw({
      ...DATA,
      pages: {
        ...DATA.pages,
        "7": withCats(TODAY_DATA.pages["7"], { spent: 1200, stillFree: 0, savings: 70, savingsEaten: true }),
      },
    });
    expect(screen.getByTestId("tree-To save-figure")).toHaveStyle({ color: t.over });
  });

  test("revision 10's bar takes Salary breakdown's colours, each category its shade and Other the quiet grey", () => {
    act(() => setAppearance(scheme));
    drawR10();
    expect(screen.getByTestId("tree-part-Commitments")).toHaveStyle({ backgroundColor: BREAKDOWN[scheme].commit });
    expect(screen.getByTestId("tree-part-Spent:Food")).toHaveStyle({ backgroundColor: scale[0] });
    expect(screen.getByTestId("tree-part-Spent:Transport")).toHaveStyle({ backgroundColor: scale[1] });
    expect(screen.getByTestId("tree-part-Spent:Other")).toHaveStyle({ backgroundColor: t.ink.ink3 });
    expect(screen.getByTestId("tree-part-Still free to spend")).toHaveStyle({
      backgroundColor: mixHex(chart[1], t.ink.bg, 0.22),
      borderColor: chart[1],
    });
    expect(screen.getByTestId("tree-part-Savings")).toHaveStyle({ backgroundColor: BREAKDOWN[scheme].kept });
    expect(screen.getAllByTestId("tree-Savings-figure")[0]).toHaveStyle({ color: t.ink.ink });
  });

  test("revision 10's savings eaten read in the scheme's red", () => {
    act(() => setAppearance(scheme));
    drawR10({
      ...DATA,
      pages: {
        ...DATA.pages,
        "7": withCats(TODAY_DATA.pages["7"], { spent: 1200, stillFree: 0, savings: 70, savingsEaten: true }),
      },
    });
    expect(screen.getByTestId("tree-Savings-figure")).toHaveStyle({ color: t.over });
  });

  test("Spending breakdown's ring and its key keep each category's shade", () => {
    act(() => setAppearance(scheme));
    drawCards([{ id: "sb", config: SPENDING_BREAKDOWN.config, data: DATA }]);
    const strokes = screen.UNSAFE_getAllByType(Circle).map((c) => c.props.stroke);
    expect(strokes.slice(0, 3)).toEqual([scale[0], scale[1], t.ink.ink3]);
    expect(screen.getAllByText("Spent on")[0]).toHaveStyle({ color: t.secondaryText });
  });
});

// Round 80 (the founder's screenshot: a lone category drawn as a huge near-white #caf0f8 ring on the dark page).
describe("Spending breakdown in dark: mid-tones in light's order", () => {
  afterEach(() => act(() => setAppearance("system")));
  const lone = { kind: "series", count: 1, sum: 22, points: [{ label: "Food", value: 22 }] };
  const loneData = { ...DATA, pages: { ...DATA.pages, "7": { ...DATA.pages["7"], reads: { cats: lone } } } };

  test("the shades lie between the template's #0077b6 and #90e0ef, strongest first as in light", () => {
    expect(categoryScale(EXPENSES_LOOK, "dark")).toEqual(["#0077b6", "#0096c7", "#00b4d8", "#48cae4", "#90e0ef"]);
    expect(categoryScale(EXPENSES_LOOK, "light")).toEqual(EXPENSES_LOOK.scale);
    const onPage = EXPENSES_CATEGORIES_DARK.map((c) => contrast(c, PAGE_DARK_INK.bg));
    // Each one more visible on the dark page than the one before, none past #90e0ef nor under #0077b6.
    onPage.forEach((r, i) => i > 0 && expect(r).toBeGreaterThan(onPage[i - 1]));
    expect(Math.min(...onPage)).toBeGreaterThanOrEqual(contrast("#0077b6", PAGE_DARK_INK.bg));
    expect(Math.max(...onPage)).toBeLessThanOrEqual(contrast("#90e0ef", PAGE_DARK_INK.bg));
    expect(EXPENSES_CATEGORIES_DARK).not.toContain(COLORS.exp5);
  });

  test("a lone Food ring, its swatch and Salary breakdown's bar all take the strongest, never #caf0f8", () => {
    act(() => setAppearance("dark"));
    drawCards([
      { id: "sb", config: SPENDING_BREAKDOWN.config, data: loneData },
      { id: "s", config: R10.SALARY_BREAKDOWN.config, data: loneData },
    ]);
    const ring = screen.UNSAFE_getAllByType(Circle).map((c) => c.props.stroke);
    expect(ring[0]).toBe("#0077b6");
    expect(ring).not.toContain(COLORS.exp5);
    expect(screen.getAllByTestId("tree-part-Spent:Food")[0]).toHaveStyle({ backgroundColor: "#0077b6" });
    // The ring's key and the tree's Food row: an 8 pt swatch in the same shade.
    const swatches = screen.UNSAFE_root.findAll(
      (n) => typeof n.type === "string" && StyleSheet.flatten(n.props.style)?.width === 8,
    ).map((n) => StyleSheet.flatten(n.props.style).backgroundColor);
    expect(swatches.filter((c) => c === "#0077b6").length).toBeGreaterThanOrEqual(2);
    expect(swatches).not.toContain(COLORS.exp5);
  });
});

test("revision 10: the tree: Spent open on its categories, Commitments opening on each by name, no Kept in the month under way", () => {
  const rent = { type: "out", what: "Rent", amount: 750, expected: false, id: "c1", day: 1 };
  const days = (TODAY_DATA.pages["7"].page.days as { date: string }[]).map((d) =>
    d.date === "2026-11-01" ? { ...d, items: [rent] } : d,
  );
  drawR10({ ...DATA, pages: { ...DATA.pages, "7": withCats(TODAY_DATA.pages["7"], { ...RUNNING, days }) } });
  expect(screen.getByTestId("tree-Spent-kids")).toHaveTextContent(/FoodRM 500TransportRM 206OtherRM 100/);
  expect(screen.queryByTestId("tree-Commitments-kids")).toBeNull();
  fireEvent.press(screen.getByTestId("tree-Commitments-toggle"));
  expect(screen.getByTestId("tree-Commitments-kids")).toHaveTextContent(/RentRM 750/);
  expect(screen.getByTestId("tree-Still free to spend-figure")).toHaveTextContent("RM 210");
  expect(screen.getByTestId("tree-Savings-figure")).toHaveTextContent("RM 254");
  expect(screen.queryByTestId("tree-Kept")).toBeNull();
  expect(screen.queryByText(/Aim: keep at least/)).toBeNull();
});

test("revision 10: savings eaten by spending read RM 70 of 254 in red, the rest dashed in the bar", () => {
  drawR10({
    ...DATA,
    pages: {
      ...DATA.pages,
      "7": withCats(TODAY_DATA.pages["7"], { spent: 1200, stillFree: 0, savings: 70, savingsEaten: true }),
    },
  });
  expect(screen.getByTestId("tree-Savings-figure")).toHaveTextContent("RM 70 of 254");
  expect(screen.getByTestId("tree-Savings-figure")).toHaveStyle({ color: COLORS.over });
  expect(screen.getByTestId("tree-part-Savings:gone")).toHaveStyle({ flexGrow: 184, borderStyle: "dashed" });
});

test("revision 10: a finished month says what it Kept over what the plan was; one overspent says so in red", () => {
  drawR10();
  setShared("pm", 6);
  expect(screen.getByTestId("tree-Kept-figure")).toHaveTextContent("RM 464");
  expect(screen.getByText("Plan was RM 254")).toBeTruthy();
  expect(screen.queryByTestId("tree-Savings")).toBeNull();
  drawR10({
    ...DATA,
    pages: { ...DATA.pages, "6": withCats(TODAY_DATA.pages["6"], { commitments: 1850, ...FINISHED, kept: -120 }) },
  });
  setShared("pm", 6);
  expect(screen.getByTestId("tree-Overspent-figure")).toHaveTextContent("RM 120");
  expect(screen.getByTestId("tree-Overspent-figure")).toHaveStyle({ color: COLORS.over });
});

test("revision 10: a later month: Commitments, Free to spend and Savings, and no Spent", () => {
  drawR10();
  setShared("pm", 8);
  expect(screen.getByTestId("tree-Free to spend")).toBeTruthy();
  expect(screen.queryByTestId("tree-Spent")).toBeNull();
});

test("the top four categories and the rest as Other, largest first", () => {
  const points = ["A", "B", "C", "D", "E"].map((label, i) => ({ label, value: (i + 1) * 10 }));
  expect(topCategories([...points, { label: "(none)", value: 5 }], 4, "Other").map((p) => [p.label, p.amount])).toEqual(
    [
      ["E", 50],
      ["D", 40],
      ["C", 30],
      ["B", 20],
      ["Other", 15],
    ],
  );
});

test("it has no month header nor a swipe of its own: it follows the one pay month", () => {
  draw();
  expect(screen.queryByTestId("head-month")).toBeNull();
  fireEvent(screen.getByTestId("pager-s-months"), "layout", { nativeEvent: { layout: { width: 300, height: 400 } } });
  expect(screen.getByTestId("pager-s-months-scroll").props.scrollEnabled).toBe(false);
  setShared("pm", 6);
  // Every pay month's page is drawn; the one on show is October's.
  expect(screen.getAllByTestId("tree-Commitments-figure").some((f) => /RM 1,850/.test(String(f.props.children)))).toBe(
    true,
  );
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
  expect(screen.getAllByTestId("tree-Commitments-figure").some((f) => /RM 1,850/.test(String(f.props.children)))).toBe(
    true,
  );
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
