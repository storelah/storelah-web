// Salary breakdown, drawn from revision 12's card: the amount shown until its eye hides it (round 87), the bar and tree (board B2) with
// Commitments, To spend (opening to Already spent and Remaining free to spend, its part of the bar splitting in two) and
// To save (board rounds 81b and 82), and no month header of its own: it follows the one pay month, as every card does.
// Revision 10's card (packages/shared/test/expenses-r10.ts), which apps hold until upgraded, still draws Spent by
// category. Spending breakdown's ring, its own card: each category in its own shade by its value (board v127, round 97),
// and with nothing spent a grey ring over every category at RM 0 (round 95).
import { act, fireEvent, screen, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { Circle } from "react-native-svg";

import {
  CALENDAR,
  DAILY_SPENDING,
  EXPENSES_V2,
  PAY_MONTH,
  SALARY_BREAKDOWN,
  SPENDING_BREAKDOWN,
} from "@storelah/shared/templates/expenses";
import { previewCollection } from "@storelah/shared/templates/preview-data";

import { mixHex } from "@storelah/shared/theme/chart";
import { contrast } from "@storelah/shared/theme/palettes";

import { qk } from "@/lib/api/queries/keys";
import { topCategories } from "@/renderer/tree/breakdown";
import { slices } from "@/renderer/tree/ring";
import { shadeFor } from "@/renderer/tree/shades";
import { treeStore } from "@/renderer/tree/store";
import type { Collection } from "@/renderer/views";
import { setAppearance, type Scheme } from "@/ui/appearance";
import {
  BLUE_LOOK,
  BREAKDOWN,
  CATEGORY_SHADES,
  categoryShades,
  CHART_EMPTY,
  COLORS,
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
  // The categories' shades, each its own by its value (round 97).
  const shades = categoryShades(EXPENSES_LOOK, scheme);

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
    expect(screen.getByTestId("tree-part-Spent:Food")).toHaveStyle({ backgroundColor: shades.food });
    expect(screen.getByTestId("tree-part-Spent:Transport")).toHaveStyle({ backgroundColor: shades.transport });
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
    expect(strokes.slice(0, 3)).toEqual([shades.food, shades.transport, t.ink.ink3]);
    expect(screen.getAllByText("Spent on")[0]).toHaveStyle({ color: t.secondaryText });
  });

  test("nothing spent: one grey ring, Spent on, and every category at RM 0 with a grey swatch in the quiet ink", () => {
    act(() => setAppearance(scheme));
    const none = { kind: "series", count: 0, sum: 0, points: [] };
    const empty = { ...DATA, pages: { ...DATA.pages, "7": { ...DATA.pages["7"], reads: { cats: none } } } };
    drawCards([{ id: "sb", config: SPENDING_BREAKDOWN.config, data: empty, table: SPENDING_TABLE }]);
    expect(screen.queryByText("Nothing spent yet")).toBeNull();
    const ring = screen.UNSAFE_getAllByType(Circle);
    expect(ring).toHaveLength(1);
    expect(ring[0].props).toMatchObject({ stroke: CHART_EMPTY[scheme], strokeWidth: 18, r: 47 });
    expect(screen.getByLabelText("Nothing spent yet")).toBeTruthy();
    expect(screen.getByText("Spent on")).toHaveStyle({ color: t.secondaryText });
    const key = screen.getByTestId("ring-empty");
    for (const name of CATEGORIES) expect(within(key).getByText(name)).toBeTruthy();
    const zeros = within(key).getAllByText("RM 0");
    expect(zeros).toHaveLength(CATEGORIES.length);
    for (const zero of zeros) expect(zero).toHaveStyle({ color: t.secondaryText });
    const swatches = key
      .findAll((n) => typeof n.type === "string" && StyleSheet.flatten(n.props.style)?.width === 8)
      .map((n) => StyleSheet.flatten(n.props.style).backgroundColor);
    expect(swatches).toEqual(CATEGORIES.map(() => CHART_EMPTY[scheme]));
  });
});

/** Expenses' Spending table as the template makes it, with its eight categories (board v127 CATS). */
const SPENDING_TABLE = previewCollection(
  EXPENSES_V2.collections.find((c) => c.key === "expenses")!,
) as unknown as Collection;
const CATEGORIES = ["Food", "Transport", "Shopping", "Fun", "Groceries", "Personal care", "Health", "Other"];

// Round 97 (the founder: "food should always be lightest blue, transport, shopping, etc... add 2 more fields"; round 96:
// "this dark blue colour has to go").
describe("each category's own shade (board v127 CAT_SHADE)", () => {
  afterEach(() => act(() => setAppearance("system")));
  const lone = { kind: "series", count: 1, sum: 22, points: [{ label: "Food", value: 22 }] };
  const loneData = { ...DATA, pages: { ...DATA.pages, "7": { ...DATA.pages["7"], reads: { cats: lone } } } };
  const ORDER = ["food", "transport", "shopping", "groceries", "fun", "personal_care", "health"];

  test("the board's shades, Food the lightest, then Transport, Shopping, Groceries, Fun, Personal care and Health", () => {
    expect(CATEGORY_SHADES.light).toEqual({
      food: "#9de3f1",
      transport: "#6ad3e9",
      shopping: "#34c1df",
      groceries: "#00abd3",
      fun: "#0094c6",
      personal_care: "#007db9",
      health: "#0067aa",
    });
    expect(CATEGORY_SHADES.dark).toEqual({
      food: "#90e0ef",
      transport: "#63d1e8",
      shopping: "#34c1df",
      groceries: "#00aed5",
      fun: "#0099c9",
      personal_care: "#0085be",
      health: "#0071b2",
    });
    // Each a step deeper than the one before: on white each reads more, on the dark page each less, none past #90e0ef.
    const onWhite = ORDER.map((v) => contrast(CATEGORY_SHADES.light[v], "#ffffff"));
    onWhite.forEach((r, i) => i > 0 && expect(r).toBeGreaterThan(onWhite[i - 1]));
    const onDark = ORDER.map((v) => contrast(CATEGORY_SHADES.dark[v], PAGE_DARK_INK.bg));
    onDark.forEach((r, i) => i > 0 && expect(r).toBeLessThan(onDark[i - 1]));
    expect(Math.max(...onDark)).toBeLessThanOrEqual(contrast("#90e0ef", PAGE_DARK_INK.bg));
    // No navy.
    for (const scheme of ["light", "dark"] as const)
      expect(Object.values(CATEGORY_SHADES[scheme])).not.toContain("#03045e");
    // Dark's only on Expenses' look, as the board's `[data-look="cyan"]`.
    expect(categoryShades(EXPENSES_LOOK, "dark")).toBe(CATEGORY_SHADES.dark);
    expect(categoryShades(EXPENSES_LOOK, "light")).toBe(CATEGORY_SHADES.light);
    expect(categoryShades(BLUE_LOOK, "dark")).toBe(CATEGORY_SHADES.light);
  });

  test("a shade follows the category's value, never its place among the choices; Other and the unknown are quiet", () => {
    const choices = [
      { value: "health", label: "Health" },
      { value: "food", label: "Food" },
      { value: "groceries", label: "Groceries" },
      { value: "other", label: "Other" },
    ];
    const shades = CATEGORY_SHADES.light;
    expect(shadeFor("Food", choices, shades, "quiet")).toBe("#9de3f1");
    expect(shadeFor("Health", choices, shades, "quiet")).toBe("#0067aa");
    expect(shadeFor("Groceries", choices, shades, "quiet")).toBe("#00abd3");
    expect(shadeFor("Other", choices, shades, "quiet")).toBe("quiet");
    expect(shadeFor("Bills", choices, shades, "quiet")).toBe("quiet");
  });

  test("Groceries and Personal care take their own shades in the ring and its key", () => {
    act(() => setAppearance("light"));
    const two = {
      kind: "series",
      count: 2,
      sum: 100,
      points: [
        { label: "Personal care", value: 30 },
        { label: "Groceries", value: 70 },
      ],
    };
    const data = { ...DATA, pages: { ...DATA.pages, "7": { ...DATA.pages["7"], reads: { cats: two } } } };
    drawCards([{ id: "sb", config: SPENDING_BREAKDOWN.config, data, table: SPENDING_TABLE }]);
    expect(screen.UNSAFE_getAllByType(Circle).map((c) => c.props.stroke)).toEqual(["#00abd3", "#007db9"]);
  });

  test("a lone Food ring, its swatch and Salary breakdown's bar all take Food's shade in dark", () => {
    act(() => setAppearance("dark"));
    drawCards([
      { id: "sb", config: SPENDING_BREAKDOWN.config, data: loneData },
      { id: "s", config: R10.SALARY_BREAKDOWN.config, data: loneData },
    ]);
    const ring = screen.UNSAFE_getAllByType(Circle).map((c) => c.props.stroke);
    expect(ring[0]).toBe("#90e0ef");
    expect(screen.getAllByTestId("tree-part-Spent:Food")[0]).toHaveStyle({ backgroundColor: "#90e0ef" });
    // The ring's key and the tree's Food row: an 8 pt swatch in the same shade.
    const swatches = screen.UNSAFE_root.findAll(
      (n) => typeof n.type === "string" && StyleSheet.flatten(n.props.style)?.width === 8,
    ).map((n) => StyleSheet.flatten(n.props.style).backgroundColor);
    expect(swatches.filter((c) => c === "#90e0ef").length).toBeGreaterThanOrEqual(2);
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
