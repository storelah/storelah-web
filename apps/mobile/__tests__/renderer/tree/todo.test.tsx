// To-do's week and month (`poc.html` v70 tdSummary, tdWeekCard, tdMonthCard), drawn from Lim's sample on the prototype's
// Sunday, 15 November: the summary and its sets in the week's fold, on Home too; the week in its card titled Schedule,
// named "This week" or by its dates with the back-to-today icon away from today, its tiles and the day picked, folding,
// as a checklist in time order that a tree button groups by list, an empty day's empty state; the month's date, badges
// and key and a date's lists, one open at a time; a tick and its Undo. Revision 4's week, its card and dots, still
// draws.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import type { BlocksConfig } from "@storelah/shared/registry/types/blocks";
import { previewRecords } from "@storelah/shared/templates/preview-overview";
import { previewBlocks, previewTables, previewCollection } from "@storelah/shared/templates/preview-data";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC, WEEK_CARD as WEEK_R9 } from "@storelah/shared/templates/todo";
import { limSample, TO_DO_TODAY } from "@storelah/shared/templates/todo-sample";

import { useFlowToast } from "@/features/numbers/FlowToast";
import { useUndo } from "@/features/shell/UndoRing";
import { qk } from "@/lib/api/queries/keys";
import { resetPeriods, treeStore } from "@/renderer/tree/store";
import type { Collection } from "@/renderer/views";
import { BackToTodayGlyph } from "@/renderer/tree/icons";
import { stripMark } from "@/renderer/tree/weekTiles";
import { dayByName } from "@/renderer/tree/listCards";
import { setAppearance } from "@/ui/appearance";
import {
  COLORS,
  EXPENSES_LOOK,
  FONTS,
  SHELF,
  TBADGE,
  TBADGE_WORDS,
  THEME,
  TICK_FILL,
  TODO_LOOK,
  lookInk,
} from "@/ui/tokens";

import { drawCards, SLUG } from "../../../test-utils/tree-fixture";

import * as TODO_R4 from "../../../../../packages/shared/test/todo-r4";
import * as TODO_R7 from "../../../../../packages/shared/test/todo-r7";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
/** How many rows each list holds, as the app's bundle says (Data's counts). */
let mockCounts = { work: 16, personal: 11 };
const mockApiFetch = jest.fn(async (path: string, _init?: RequestInit): Promise<unknown> =>
  path === `/api/apps/${SLUG}`
    ? {
        collections: [
          { ...WORK, recordCount: mockCounts.work },
          { ...wire("personal"), recordCount: mockCounts.personal },
        ],
      }
    : { ok: true },
);
jest.mock("@/lib/api/client", () => ({
  ...jest.requireActual("@/lib/api/client"),
  apiFetch: (path: string, init?: RequestInit) => mockApiFetch(path, init),
}));

/** Revision 8's week, the tiles with the day's head over its checklist: what an app not yet upgraded draws. */
const stripless = (node: unknown): unknown =>
  Array.isArray(node)
    ? node.map(stripless)
    : node && typeof node === "object"
      ? Object.fromEntries(
          Object.entries(node)
            .filter(([k]) => k !== "strip" && k !== "bare")
            .map(([k, v]) => [k, stripless(v)]),
        )
      : node;
const WEEK_CARD = stripless(WEEK_R9) as typeof WEEK_R9;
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
const work = tables.get("work")!;
const wire = (key: string) => ({ ...previewCollection(spec.collections.find((c) => c.key === key)!), createdAt: "" });
const WORK = wire("work") as unknown as Collection;
const blocks = (config: object) =>
  previewBlocks(work, config as unknown as BlocksConfig, TO_DO_TODAY, tables) as unknown as Record<string, unknown>;

/** The row of a to-do by its words. */
const idOf = (what: string) => [...tables.values()].flatMap((t) => t.entries).find((e) => e.data.what === what)!.id;

const draw = (card: { config: object }, data = blocks(card.config)) =>
  drawCards([{ config: card.config as Record<string, unknown>, data, table: WORK }]);

/** What each tick sent: the entry and its change. */
const patches = () =>
  mockApiFetch.mock.calls
    .filter(([, init]) => init?.method === "PATCH")
    .map(([path, init]) => ({ path, body: JSON.parse(String(init!.body)) as unknown }));

beforeEach(() => {
  mockApiFetch.mockClear();
  mockCounts = { work: 16, personal: 11 };
  useFlowToast.getState().clear();
  useUndo.setState({ offer: null, told: false });
});

describe("the summary", () => {
  test("says what's overdue and what's due today, each count a button, with no full stop (round 75b)", () => {
    draw(WEEK_CARD);
    const sentence = within(screen.getByTestId("summary"));
    expect(sentence.getByText("You have")).toBeTruthy();
    expect(sentence.getByText("and")).toBeTruthy();
    expect(screen.getByTestId("summary-overdue").props.accessibilityState).toEqual({ selected: false });
    expect(sentence.getByText("1 overdue item")).toBeTruthy();
    expect(sentence.getByText("4 due today")).toBeTruthy();
    // Each count wraps with "You have" or "and" before it as one unit, never alone on a line (board v114).
    const phrases = screen.getAllByTestId("summary-phrase");
    expect(phrases.map((p) => p.props.children.length)).toEqual([2, 2]);
    expect(phrases[0]).toHaveTextContent("You have1 overdue item");
    expect(phrases[1]).toHaveTextContent("and4 due today");
    for (const p of phrases) {
      expect(p).toHaveStyle({ flexDirection: "row", gap: 6 });
      expect(StyleSheet.flatten(p.props.style).flexWrap).toBeUndefined();
    }
    expect(screen.getByTestId("summary")).toHaveStyle({ flexWrap: "wrap" });
    expect(sentence.queryByText(".")).toBeNull();
    expect(sentence.queryByText(/upcoming/)).toBeNull();
    expect(sentence.queryByText(/caught up/)).toBeNull();
  });

  test("none due today says tomorrow's; none this week says it's all caught up, in green after what's overdue", () => {
    type Rows = typeof lim.work.rows;
    const later = (date: string) => (rows: Rows) => rows.map((r) => (r.date === "2026-11-15" ? { ...r, date } : r));
    const sample = (move: (rows: Rows) => Rows) => {
      const moved = previewTables(spec, { work: move(lim.work.rows), personal: move(lim.personal.rows) }, TO_DO_TODAY);
      return previewBlocks(
        moved.get("work")!,
        WEEK_CARD.config as unknown as BlocksConfig,
        TO_DO_TODAY,
        moved,
      ) as unknown as Record<string, unknown>;
    };
    // Today's moved to a later week: tomorrow's (the standup, the design review and Pos Laju) is said.
    draw(WEEK_CARD, sample(later("2026-11-30")));
    expect(screen.getByText("3 due tomorrow")).toBeTruthy();
    // Nothing left this week (on a Sunday, after tomorrow there's none of it): caught up, after the overdue one.
    const caught = blocks(WEEK_CARD.config) as { reads: Record<string, unknown> };
    for (const read of ["todayWork", "todayPersonal", "tomorrowWork", "tomorrowPersonal"])
      caught.reads[read] = { kind: "rows", rows: [], count: 0 };
    draw(WEEK_CARD, caught as unknown as Record<string, unknown>);
    expect(screen.getByText("1 overdue item")).toBeTruthy();
    expect(screen.getByTestId("summary-caught-up").props.children).toBe("You're all caught up this week");
    expect(screen.queryByText("and")).toBeNull();
    // With nothing overdue either, the green line alone, while there's still something later on.
    caught.reads.overWork = { kind: "rows", rows: [], count: 0 };
    draw(WEEK_CARD, caught as unknown as Record<string, unknown>);
    expect(screen.queryByText("You have")).toBeNull();
    expect(screen.getByTestId("summary-caught-up")).toBeTruthy();
  });

  test("a count shows its set in the week's fold, a day's with no day over it, and brings the week under the bar", () => {
    const { scroll } = draw(WEEK_CARD);
    fireEvent.press(screen.getByTestId("summary-today"));
    expect(screen.getByTestId("summary-today").props.accessibilityState).toEqual({ selected: true });
    expect(scroll.toCard).toHaveBeenCalledWith("k1", expect.any(Number));
    expect(screen.getByLabelText("Today, 4 to-dos")).toBeTruthy();
    const set = within(screen.getByTestId("day-set-list"));
    expect(set.queryAllByText(/^(Today|Tomorrow|\w+day \d+\w\w \w{3})$/)).toHaveLength(0);
    // Today's, timed first and soonest first across the lists, each with its list and type.
    const today = set.getAllByText(/^(Review the pricing deck|Call Mum|Plan the week|Buy groceries)$/);
    expect(today.map((t) => t.props.children)).toEqual([
      "Review the pricing deck",
      "Call Mum",
      "Plan the week",
      "Buy groceries",
    ]);
    // A checklist: no "Work · Task" under each (the founder, 16 Nov).
    expect(set.queryAllByText(/·/)).toHaveLength(0);
    expect(set.queryAllByText(/^(Work|Personal|Task)$/)).toHaveLength(0);
    // No day is picked while it shows.
    expect(screen.getByTestId("tile-2026-11-15").props.accessibilityState).toEqual({ selected: false });
    // The same count again goes back to the day.
    fireEvent.press(screen.getByTestId("summary-today"));
    expect(screen.getByLabelText("Today 15th Nov")).toBeTruthy();
  });

  test("a tap on a day goes back to it, open, and unpicks the count", () => {
    draw(WEEK_CARD);
    fireEvent.press(screen.getByTestId("summary-overdue"));
    expect(screen.getByLabelText("Overdue, 1 to-do")).toBeTruthy();
    expect(within(screen.getByTestId("day-set-list")).getByText("Friday 13th Nov")).toBeTruthy();
    fireEvent.press(screen.getByTestId("tile-2026-11-12"));
    expect(screen.getByLabelText("Thursday 12th Nov")).toBeTruthy();
    expect(screen.getByText("Investor call")).toBeTruthy();
    expect(screen.getByTestId("summary-overdue").props.accessibilityState).toEqual({ selected: false });
  });

  test("a tick in a set keeps its row, struck through, and its count follows to none, still pressed", async () => {
    const { redraw } = draw(WEEK_CARD);
    fireEvent.press(screen.getByTestId("summary-overdue"));
    fireEvent.press(screen.getByLabelText("Mark done: Fix the login bug on Android"));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0].path).toBe(`/api/records/${idOf("Fix the login bug on Android")}`);
    expect(useUndo.getState().offer?.what).toBe("Done");
    // The cached read shows it done at once (patchBlockRows)...
    const ticked = blocks(WEEK_CARD.config) as { reads: Record<string, { rows: { data: object }[] }> };
    const late = ticked.reads.overWork.rows[0];
    late.data = { ...late.data, done: true };
    const card = (data: unknown) => [{ config: WEEK_CARD.config as Record<string, unknown>, data, table: WORK }];
    redraw(card(ticked));
    expect(screen.getByText("no overdue items")).toBeTruthy();
    expect(screen.getByTestId("summary-overdue").props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByLabelText("Overdue, All done")).toBeTruthy();
    // ...and the next read leaves it out: the set keeps it, ticked, until it closes.
    const read = blocks(WEEK_CARD.config) as { reads: Record<string, unknown> };
    read.reads.overWork = { kind: "rows", rows: [], count: 0 };
    redraw(card(read));
    expect(screen.getByLabelText("Mark not done: Fix the login bug on Android")).toBeTruthy();
    expect(screen.getByText("no overdue items")).toBeTruthy();
    // Unticked there, it is open again at once, in the row, the head and the count, before any read comes back.
    fireEvent.press(screen.getByLabelText("Mark not done: Fix the login bug on Android"));
    expect(screen.getByLabelText("Mark done: Fix the login bug on Android")).toBeTruthy();
    expect(screen.getByLabelText("Overdue, 1 to-do")).toBeTruthy();
    expect(screen.getByText("1 overdue item")).toBeTruthy();
    await waitFor(() => expect(patches()).toHaveLength(2));
    fireEvent.press(screen.getByTestId("summary-overdue"));
    expect(screen.queryByText("no overdue items")).toBeNull();
    expect(screen.getByText("4 due today")).toBeTruthy();
  });

  test("the ring's Undo opens a row the set keeps at once, as a tick there does", async () => {
    const { redraw } = draw(WEEK_CARD);
    fireEvent.press(screen.getByTestId("summary-overdue"));
    fireEvent.press(screen.getByLabelText("Mark done: Fix the login bug on Android"));
    await waitFor(() => expect(patches()).toHaveLength(1));
    // The next read leaves it out: only the set's kept row holds it.
    const read = blocks(WEEK_CARD.config) as { reads: Record<string, unknown> };
    read.reads.overWork = { kind: "rows", rows: [], count: 0 };
    redraw([{ config: WEEK_CARD.config as Record<string, unknown>, data: read, table: WORK }]);
    expect(screen.getByLabelText("Mark not done: Fix the login bug on Android")).toBeTruthy();
    expect(useUndo.getState().offer).not.toBeNull();
    act(() => useUndo.getState().take());
    expect(screen.getByLabelText("Mark done: Fix the login bug on Android")).toBeTruthy();
    expect(screen.getByText("1 overdue item")).toBeTruthy();
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1].path).toBe(`/api/records/${idOf("Fix the login bug on Android")}`);
  });

  test("with nothing left anywhere: no summary at all with no to-dos, else one plain line, Nothing coming up", async () => {
    const empty = previewTables(spec, { work: [], personal: [] }, TO_DO_TODAY);
    const none = previewBlocks(empty.get("work")!, WEEK_CARD.config as unknown as BlocksConfig, TO_DO_TODAY, empty);
    mockCounts = { work: 0, personal: 0 };
    const { client } = draw(WEEK_CARD, none as unknown as Record<string, unknown>);
    await waitFor(() => expect(client.getQueryData(qk.app(SLUG))).toBeDefined());
    expect(screen.queryByTestId("summary-empty")).toBeNull();
    expect(screen.queryByText("Start by creating your first to-do")).toBeNull();
    expect(screen.queryByText("Speak into the app")).toBeNull();
    expect(screen.queryByText("You have")).toBeNull();
    // Done or undated ones only: nothing coming up, said once, with no hint and no wave.
    mockCounts = { work: 2, personal: 0 };
    draw(WEEK_CARD, none as unknown as Record<string, unknown>);
    await waitFor(() => expect(screen.getByTestId("summary-empty")).toHaveTextContent("Nothing coming up"));
    expect(screen.queryByText("Speak into the app")).toBeNull();
  });

  test("is drawn on Home too, where a count opens the app page with its set shown", () => {
    const open = jest.fn();
    drawCards(
      [{ config: WEEK_CARD.config as Record<string, unknown>, data: blocks(WEEK_CARD.config), table: WORK }],
      undefined,
      true,
      open,
    );
    expect(screen.getByText("You have")).toBeTruthy();
    fireEvent.press(screen.getByTestId("summary-today"));
    expect(open).toHaveBeenCalledTimes(1);
    // Home shows its day as always; the page opens with the set, after its own reset (resetPeriods), afresh: the rows
    // the page kept for a set on an earlier visit don't come back with it.
    expect(screen.queryByTestId("day-set-list")).toBeNull();
    const row = { id: "r9", seq: 9, data: { what: "Ticked before", date: TO_DO_TODAY, done: true } };
    treeStore(SLUG)
      .getState()
      .setValue("k1:~kept", {
        set: "today",
        rows: { r9: { row, list: { label: "Work", rows: "$read.todayWork", tone: "list1" } } },
      });
    resetPeriods(SLUG, [{ id: "k1", config: WEEK_CARD.config }]);
    expect(treeStore(SLUG).getState().values["k1:set"]).toBe("today");
    expect(treeStore(SLUG).getState().values["k1:~kept"]).toBeUndefined();
  });
});

describe("the week", () => {
  test("which week it is, alone on its row; each tile says what's still to do in each list, or a tick, Free or All done", () => {
    draw(WEEK_CARD);
    // Revision 8 (v88): the week's name alone, no month over it; revision 7 had "November" over "This week".
    expect(screen.getByTestId("head-month")).toHaveTextContent("This week");
    expect(screen.queryByText("November")).toBeNull();
    draw(TODO_R7.WEEK_CARD);
    expect(screen.getAllByText("November").length).toBeGreaterThan(0);
    expect(screen.getAllByText("This week").length).toBeGreaterThan(0);
    draw(WEEK_CARD);
    const tile = (date: string) => within(screen.getByTestId(`tile-${date}`));
    // A tick with no words: grey with nothing that day, in the app's colour when all are done, each read out.
    expect(tile("2026-11-09").getByLabelText("Free")).toBeTruthy();
    expect(tile("2026-11-09").queryByText("Free")).toBeNull();
    expect(tile("2026-11-12").getByLabelText("All done")).toBeTruthy();
    expect(tile("2026-11-12").queryByText("All done")).toBeNull();
    expect(tile("2026-11-13").getByText("Work")).toBeTruthy();
    expect(tile("2026-11-13").getByText("1")).toBeTruthy();
    expect(tile("2026-11-15").getByText("Today")).toBeTruthy();
    expect(tile("2026-11-15").getAllByText("2")).toHaveLength(2);
    expect(tile("2026-11-15").getByText("Personal")).toBeTruthy();
    expect(screen.getByLabelText("Today 15: 2 Work, 2 Personal to do")).toBeTruthy();
    // Each box leads with its date, 22/26 semibold at the top left, the weekday under it (round 41).
    const date = screen.getByTestId("tile-date-2026-11-13");
    expect(date).toHaveTextContent("13");
    expect(StyleSheet.flatten(date.props.style)).toMatchObject({ fontSize: 22, lineHeight: 26 });
    expect(tile("2026-11-13").getByText("Fri")).toBeTruthy();
  });

  test("sits in its card titled Schedule (round 78) with no dots; revision 4's week keeps its card and dots until upgraded", () => {
    draw(WEEK_CARD);
    expect(within(screen.getByTestId("card-k1")).getByText("Schedule")).toBeTruthy();
    expect(screen.queryAllByLabelText("Week 2 of 4 in November")).toHaveLength(0);
    draw(TODO_R4.WEEK_CARD);
    expect(screen.getByTestId("card-k1")).toBeTruthy();
    expect(screen.getAllByLabelText("Week 2 of 4 in November").length).toBeGreaterThan(0);
    // Its day still opens, as a checklist.
    fireEvent.press(screen.getByTestId("day-head"));
    expect(within(screen.getByTestId("day-list")).getByText("Buy groceries")).toBeTruthy();
  });

  test("away from today it's named by its dates, and the round back-to-today icon brings today back (round 53)", async () => {
    draw(WEEK_CARD);
    const back = () => screen.queryAllByLabelText("Back to today, Sunday 15 Nov");
    expect(back()).toHaveLength(0);
    expect(screen.queryByTestId("head-today")).toBeNull();
    fireEvent.press(screen.getByLabelText("Earlier week"));
    await waitFor(() => expect(screen.getAllByText("2 – 8 Nov").length).toBeGreaterThan(0));
    fireEvent.press(screen.getByLabelText("Later week"));
    await waitFor(() => expect(back()).toHaveLength(0));
    // Another day of this week picked: the icon shows too.
    fireEvent.press(screen.getByTestId("tile-2026-11-12"));
    expect(back().length).toBeGreaterThan(0);
    fireEvent.press(back()[0]);
    await waitFor(() => expect(screen.getByLabelText("Today 15th Nov")).toBeTruthy());
    expect(back()).toHaveLength(0);
    fireEvent.press(screen.getByLabelText("Later week"));
    await waitFor(() => expect(screen.getAllByText("16 – 22 Nov").length).toBeGreaterThan(0));
    fireEvent.press(back()[0]);
    await waitFor(() => expect(screen.getByLabelText("Today 15th Nov")).toBeTruthy());
    expect(screen.getAllByText("This week").length).toBeGreaterThan(0);
  });

  test("today has a badge in the app's colour of what's still to do in both lists", () => {
    draw(WEEK_CARD);
    // VoiceOver reads the day's counts; the badge is for the eye.
    const hidden = { includeHiddenElements: true };
    expect(within(screen.getByTestId("tile-2026-11-15")).getByTestId("tile-today-badge", hidden).props.children).toBe(
      4,
    );
    expect(within(screen.getByTestId("tile-2026-11-13")).queryByTestId("tile-today-badge", hidden)).toBeNull();
  });

  test("nothing picked is today, folded; its chevron opens one checklist in time order, both lists together", () => {
    draw(WEEK_CARD);
    expect(screen.getByLabelText("Today 15th Nov")).toBeTruthy();
    expect(screen.getByTestId("tile-2026-11-15").props.accessibilityState).toEqual({ selected: true });
    expect(screen.queryByTestId("day-list")).toBeNull();
    fireEvent.press(screen.getByTestId("day-head"));
    const list = within(screen.getByTestId("day-list"));
    const titles = list.getAllByText(/^(Review the pricing deck|Call Mum|Plan the week|Buy groceries)$/);
    expect(titles.map((t) => t.props.children)).toEqual([
      "Review the pricing deck",
      "Call Mum",
      "Plan the week",
      "Buy groceries",
    ]);
    // No list names over or under them; each time in plain words; a High priority says "High priority" before its time (rounds 51, 93).
    expect(list.queryAllByText(/^(Work|Personal|Task)$/)).toHaveLength(0);
    expect(list.getAllByText("8 pm")).toHaveLength(2);
    expect(list.getByText("9 pm")).toBeTruthy();
    expect(screen.getByLabelText("Review the pricing deck, High priority, 8 pm").props.accessibilityHint).toBe(
      "Opens it",
    );
    expect(list.getAllByText("High priority")).toHaveLength(1);
    expect(screen.getByLabelText("Plan the week, 9 pm")).toBeTruthy();
  });

  test("the tree button groups it by list, 0/2 · Work, then Personal's, with no headings of type; again it's flat", () => {
    draw(WEEK_CARD);
    // Only on a day open with to-dos.
    expect(screen.queryByTestId("day-group")).toBeNull();
    fireEvent.press(screen.getByTestId("day-head"));
    fireEvent.press(screen.getByTestId("day-group"));
    expect(screen.getByTestId("day-group").props.accessibilityState).toEqual({ selected: true });
    const work = within(screen.getByTestId("tree-Work"));
    expect(work.getByText("0/2")).toBeTruthy();
    expect(work.getByText("Work")).toBeTruthy();
    // Revision 9: Work's type left the spec (round 51), so its rows sit straight under its head.
    expect(work.queryByText(/^(Task|Meeting|Other)$/)).toBeNull();
    expect(work.getByText("Review the pricing deck")).toBeTruthy();
    const personal = within(screen.getByTestId("tree-Personal"));
    expect(personal.getByText("0/2")).toBeTruthy();
    expect(personal.getByText("Call Mum")).toBeTruthy();
    // A done one counts: Thursday's investor call.
    fireEvent.press(screen.getByTestId("tile-2026-11-12"));
    expect(within(screen.getByTestId("tree-Work")).getByText("1/1")).toBeTruthy();
    fireEvent.press(screen.getByTestId("day-group"));
    expect(screen.queryByTestId("tree-Work")).toBeNull();
    expect(screen.getByText("Investor call")).toBeTruthy();
  });

  test("a set across days, grouped, says each to-do's day under its title; a one-day set never does", () => {
    draw(WEEK_CARD);
    fireEvent.press(screen.getByTestId("summary-overdue"));
    // Flat, its day is a heading over its rows.
    expect(within(screen.getByTestId("day-set-list")).getByText("Friday 13th Nov")).toBeTruthy();
    fireEvent.press(screen.getByTestId("day-set-group"));
    const tree = within(screen.getByTestId("tree-Work"));
    expect(tree.getByText("Fri 13 Nov")).toBeTruthy();
    expect(screen.queryByText("Friday 13th Nov")).toBeNull();
    // The grouping holds for today's set, which names no day on its rows.
    fireEvent.press(screen.getByTestId("summary-today"));
    expect(within(screen.getByTestId("tree-Personal")).getByText("Call Mum")).toBeTruthy();
    expect(within(screen.getByTestId("tree-Work")).queryByText("Today")).toBeNull();
  });

  test("a tap on another tile picks it and opens it; on the picked one it folds and opens; so does its chevron", () => {
    draw(WEEK_CARD);
    fireEvent.press(screen.getByTestId("tile-2026-11-12"));
    expect(screen.getByLabelText("Thursday 12th Nov")).toBeTruthy();
    expect(screen.getByText("Investor call")).toBeTruthy();
    expect(screen.getByLabelText("Mark not done: Investor call")).toBeTruthy();
    fireEvent.press(screen.getByTestId("tile-2026-11-12"));
    expect(screen.queryByText("Investor call")).toBeNull();
    fireEvent.press(screen.getByTestId("day-head"));
    expect(screen.getByText("Investor call")).toBeTruthy();
    fireEvent.press(screen.getByTestId("tile-2026-11-10"));
    expect(screen.getByText("Nothing planned")).toBeTruthy();
    // The one empty state (round 75b): its art over the words.
    expect(screen.getByTestId("todo-nothing-art", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId("day-group")).toBeNull();
  });

  test("another week picks nothing; back on this one, today is picked again, folded", async () => {
    draw(WEEK_CARD);
    fireEvent.press(screen.getByTestId("tile-2026-11-12"));
    fireEvent.press(screen.getByLabelText("Later week"));
    await waitFor(() => expect(screen.getAllByText("16 – 22 Nov").length).toBeGreaterThan(0));
    for (let d = 16; d <= 22; d++)
      expect(screen.getByTestId(`tile-2026-11-${d}`).props.accessibilityState).toEqual({ selected: false });
    // No day picked on it; only the back-to-today icon names a date.
    expect(screen.queryByLabelText(/^(?!Back to today).*Nov$/)).toBeNull();
    fireEvent.press(screen.getByLabelText("Earlier week"));
    await waitFor(() => expect(screen.getByLabelText("Today 15th Nov")).toBeTruthy());
    expect(screen.queryByLabelText("Thursday 12th Nov")).toBeNull();
    expect(screen.queryByText("Review the pricing deck")).toBeNull();
  });

  test("a list cut at the rows its read sends a day says how many more are in Data", () => {
    const data = blocks(WEEK_CARD.config) as { pages: Record<string, { reads: Record<string, unknown> }> };
    const page = data.pages["2026-11-09"];
    const read = page.reads.work as { days: { day: string; count: number }[] };
    page.reads.work = { ...read, days: read.days.map((d) => (d.day === TO_DO_TODAY ? { ...d, count: 30 } : d)) };
    draw(WEEK_CARD, data);
    fireEvent.press(screen.getByTestId("day-head"));
    expect(screen.getByText("and 28 more in Data")).toBeTruthy();
  });

  test("a tick marks it done, offers the undo ring, and its Undo opens it again", async () => {
    draw(WEEK_CARD);
    fireEvent.press(screen.getByTestId("day-head"));
    const id = idOf("Plan the week");
    fireEvent.press(screen.getByLabelText("Mark done: Plan the week"));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ path: `/api/records/${id}`, body: { data: { done: true }, intent: "tick" } });
    // No toast: the ring, "Undo Done".
    expect(useFlowToast.getState().message).toBeNull();
    expect(useUndo.getState().offer?.what).toBe("Done");
    await act(async () => useUndo.getState().take());
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1].body).toEqual({ data: { done: false }, intent: "tick" });
  });

  test("opening a done one again says nothing", async () => {
    draw(WEEK_CARD);
    fireEvent.press(screen.getByTestId("tile-2026-11-12"));
    fireEvent.press(screen.getByLabelText("Mark not done: Investor call"));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0].body).toEqual({ data: { done: false }, intent: "tick" });
    expect(useFlowToast.getState().message).toBeNull();
    expect(useUndo.getState().offer).toBeNull();
  });

  // poc.html v58: a sideways swipe on the week belongs to Home's pager, which moves to the next app.
  test.each([
    ["the app page", false],
    ["Home", true],
  ])("on %s it takes no swipe and its ‹ › step it", async (_, onHome) => {
    drawCards(
      [{ config: WEEK_CARD.config as Record<string, unknown>, data: blocks(WEEK_CARD.config), table: WORK }],
      undefined,
      onHome,
    );
    fireEvent(screen.getByTestId("pager-k1-weeks"), "layout", { nativeEvent: { layout: { width: 300, height: 400 } } });
    expect(screen.getByTestId("pager-k1-weeks-scroll").props.scrollEnabled).toBe(false);
    fireEvent.press(screen.getByLabelText("Later week"));
    await waitFor(() => expect(screen.getAllByText("16 – 22 Nov").length).toBeGreaterThan(0));
    // Away from this week the head gains the back-to-today button (round 80), which redraws the arrows' row: wait for
    // that row to settle before pressing, or a slow full run presses an arrow that has just been replaced.
    await waitFor(() => expect(screen.getByLabelText(/^Back to today/)).toBeTruthy());
    fireEvent.press(screen.getByLabelText("Earlier week"));
    await waitFor(() => expect(screen.getByLabelText("Today 15th Nov")).toBeTruthy());
  });
});

// Revision 7's month (packages/shared/test/todo-r7.ts), which apps not yet upgraded keep: the phone still draws it.
// Revision 8's is in calendar-v88.test.tsx.
describe("the month", () => {
  const MONTH_CARD = TODO_R7.MONTH_CARD;
  test("today's date large over its month, the key under the grid, and a badge per list on each date", () => {
    draw(MONTH_CARD);
    expect(screen.getAllByLabelText("15 November 2026").length).toBeGreaterThan(0);
    // The weekday bar and the key are for the eye; each date's label says it all.
    const hidden = { includeHiddenElements: true };
    expect(screen.getAllByText("Mon", hidden).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Personal", hidden).length).toBeGreaterThan(0);
    const date = (d: string) => within(screen.getByTestId(`date-${d}`));
    expect(date("2026-11-15").getAllByText("2")).toHaveLength(2);
    expect(date("2026-11-12").queryByText("1")).toBeNull();
    expect(screen.getByLabelText("Monday 16 November: 2 Work, 1 Personal to do")).toBeTruthy();
    expect(screen.getByLabelText("Thursday 12 November: all done")).toBeTruthy();
  });

  test("the months either side aren't shown: their cells in the first and last weeks stay empty", () => {
    draw(MONTH_CARD);
    // November 2026 starts on a Sunday: 26 to 31 October before it, 1 to 6 December after it, none of them drawn.
    expect(screen.queryByTestId("date-2026-10-31")).toBeNull();
    const grid = within(screen.getAllByTestId("grid")[0]);
    const hidden = { includeHiddenElements: true };
    expect(grid.queryAllByText("31", hidden)).toHaveLength(0);
    expect(grid.getAllByText("6", hidden)).toHaveLength(1);
  });

  test("the date picked takes the header; another month shows its name over its year", async () => {
    draw(MONTH_CARD);
    fireEvent.press(screen.getByTestId("date-2026-11-16"));
    expect(screen.getAllByLabelText("16 November 2026").length).toBeGreaterThan(0);
    fireEvent.press(screen.getByLabelText("Later month"));
    await waitFor(() => expect(screen.getAllByLabelText("December 2026").length).toBeGreaterThan(0));
  });

  test("a date picked shows its lists, opening one at a time; a tap on it again unpicks it", () => {
    draw(MONTH_CARD);
    fireEvent.press(screen.getByTestId("date-2026-11-15"));
    expect(screen.getByText("15th November")).toBeTruthy();
    expect(screen.getAllByText("to do")).toHaveLength(2);
    fireEvent.press(screen.getByTestId("day-Work"));
    expect(screen.getByTestId("day-Work-rows")).toBeTruthy();
    expect(screen.getByText("Review the pricing deck")).toBeTruthy();
    fireEvent.press(screen.getByTestId("day-Personal"));
    expect(screen.queryByTestId("day-Work-rows")).toBeNull();
    expect(screen.getByText("Call Mum")).toBeTruthy();
    fireEvent.press(screen.getByTestId("date-2026-11-12"));
    expect(screen.getByText("All done")).toBeTruthy();
    fireEvent.press(screen.getByTestId("date-2026-11-12"));
    expect(screen.queryByTestId("day")).toBeNull();
  });

  test("a to-do's time sits on the grey .tbadge, the same badge as a preview's", () => {
    draw(MONTH_CARD);
    fireEvent.press(screen.getByTestId("date-2026-11-15"));
    fireEvent.press(screen.getByTestId("day-Work"));
    const badge = screen.getByTestId(`todo-${idOf("Review the pricing deck")}-time`);
    expect(StyleSheet.flatten(badge.props.style)).toEqual(TBADGE);
    expect(StyleSheet.flatten(within(badge).getByText("8 pm").props.style)).toMatchObject(TBADGE_WORDS);
  });

  test("a date with nothing on it says so", () => {
    draw(MONTH_CARD);
    fireEvent.press(screen.getByTestId("date-2026-11-25"));
    expect(screen.getByText("Nothing planned")).toBeTruthy();
  });

  test("it still swipes", () => {
    draw(MONTH_CARD);
    fireEvent(screen.getByTestId("pager-k1-months"), "layout", {
      nativeEvent: { layout: { width: 300, height: 400 } },
    });
    expect(screen.getByTestId("pager-k1-months-scroll").props.scrollEnabled).toBe(true);
  });
});

// Revision 9 (board v93 `.wk-strip`, round 50): the week as one row of seven days, the day's to-dos under it with no
// head, in the day sheet's single lines.
describe("the week strip", () => {
  // Round 80 (the founder, 1 Dec): one mark per meaning, the day picked on the grey disc, today underlined.
  test("a day is marked as picked, as today, as both or as neither", () => {
    expect(stripMark("2026-11-15", null, "2026-11-15")).toEqual({ selected: false, today: true });
    expect(stripMark("2026-11-15", "2026-11-15", "2026-11-15")).toEqual({ selected: true, today: true });
    expect(stripMark("2026-11-13", "2026-11-13", "2026-11-15")).toEqual({ selected: true, today: false });
    expect(stripMark("2026-11-15", "2026-11-13", "2026-11-15")).toEqual({ selected: false, today: true });
    expect(stripMark("2026-11-14", "2026-11-13", "2026-11-15")).toEqual({ selected: false, today: false });
  });

  test("seven days in a row, today picked, its to-dos under it at once with no head; a tap moves the pick", () => {
    draw(WEEK_R9);
    expect(screen.getByText("Sun")).toHaveStyle({ color: COLORS.ink });
    expect(screen.getByTestId("tile-mark-2026-11-15")).toHaveStyle({ backgroundColor: THEME.light.ink.surface });
    expect(screen.getByTestId("tile-date-2026-11-15")).toHaveStyle({ color: COLORS.ink });
    expect(screen.getByTestId("tile-today-2026-11-15")).toBeTruthy();
    expect(screen.queryByTestId("tile-today-badge")).toBeNull();
    expect(screen.queryByTestId("day-head")).toBeNull();
    const list = within(screen.getByTestId("day-list"));
    const titles = list.getAllByText(/^(Review the pricing deck|Call Mum|Plan the week|Buy groceries)$/);
    expect(titles.map((t) => t.props.children)).toEqual([
      "Review the pricing deck",
      "Call Mum",
      "Plan the week",
      "Buy groceries",
    ]);
    // Round 51: a High priority's row says "High priority" (round 93) before its time, on the soft grey in To-do's ink; Normal says nothing.
    const deck = idOf("Review the pricing deck");
    expect(screen.getByTestId(`todo-${deck}-badge`)).toHaveStyle({ backgroundColor: COLORS.surface, height: 20 });
    // In the look's ink: the fixture draws in the default look, as To-do's page draws in its own (#c2410c).
    expect(within(screen.getByTestId(`todo-${deck}-badge`)).getByText("High priority")).toHaveStyle({
      color: EXPENSES_LOOK.accentInk,
      fontSize: 12,
    });
    expect(screen.queryByTestId(`todo-${idOf("Plan the week")}-badge`)).toBeNull();
    expect(screen.queryByTestId(`todo-${idOf("Call Mum")}-badge`)).toBeNull();
    fireEvent.press(screen.getByTestId("tile-2026-11-13"));
    expect(screen.getByTestId("tile-mark-2026-11-13")).toHaveStyle({ backgroundColor: THEME.light.ink.surface });
    expect(StyleSheet.flatten(screen.getByTestId("tile-mark-2026-11-15").props.style).backgroundColor).toBeUndefined();
    expect(screen.getByTestId("tile-today-2026-11-15")).toBeTruthy();
    expect(screen.getByTestId("tile-2026-11-13").props.accessibilityState).toEqual({ selected: true });
    expect(screen.getByTestId("day-list")).toBeTruthy();
  });

  test("a day gone with nothing on it says No to-dos, never its day (board v120 tdFree, round 93)", () => {
    const data = blocks(WEEK_R9.config) as {
      reads: Record<string, { kind?: string; days?: { date: string; rows: unknown[] }[] }>;
    };
    const busy = new Set(
      Object.values(data.reads).flatMap((r) =>
        r.kind === "days" ? (r.days ?? []).filter((d) => d.rows.length).map((d) => d.date) : [],
      ),
    );
    const week = ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14"];
    const free = week.find((d) => !busy.has(d));
    expect(free).toBeDefined();
    draw(WEEK_R9, data as unknown as Record<string, unknown>);
    fireEvent.press(screen.getByTestId(`tile-${free}`));
    // A day gone by under the strip: "No to-dos", never its day, which the strip shows (round 93), with no Add.
    expect(screen.getByTestId("todo-day-free")).toHaveTextContent("No to-dos");
    expect(screen.getByTestId("todo-day-free")).not.toHaveTextContent(dayByName(free!));
    expect(screen.queryByTestId("todo-day-add")).toBeNull();
    expect(screen.queryByText("Nothing planned")).toBeNull();
  });
});

describe("in light and dark (Settings › Appearance)", () => {
  afterEach(() => act(() => setAppearance("system")));

  // Round 80 (the founder, 1 Dec: "Remove the blue colour. Indicate today as the underline date, and the current circular
  // grey colour will be the selected date indicator"): the three marks, and never the brand's blue.
  test.each(["light", "dark"] as const)("the strip's marks in %s: today alone, picked alone, both", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    // Round 97: the picked day's grey box (`--surface`), 46 wide, 10 above and below, radius 10.
    const grey = t.ink.surface;
    const disc = (date: string) => StyleSheet.flatten(screen.getByTestId(`tile-mark-${date}`).props.style);
    const number = (date: string) => StyleSheet.flatten(screen.getByTestId(`tile-date-${date}`).props.style);
    const blue = [COLORS.brand, t.brandInk];
    draw(WEEK_R9);
    // Today picked (nothing else picked yet): the grey box and the underline, SemiBold in ink.
    expect(disc("2026-11-15")).toMatchObject({
      backgroundColor: grey,
      width: 46,
      paddingVertical: 10,
      borderRadius: 10,
    });
    expect(number("2026-11-15")).toMatchObject({ color: t.ink.ink, fontFamily: FONTS.semibold, fontSize: 17 });
    expect(screen.getByTestId("tile-today-2026-11-15")).toHaveStyle({ height: 2, backgroundColor: t.ink.ink });
    // Another day picked: it takes the grey disc, SemiBold in ink, with no underline; today keeps only its underline.
    fireEvent.press(screen.getByTestId("tile-2026-11-13"));
    expect(disc("2026-11-13").backgroundColor).toBe(grey);
    expect(number("2026-11-13")).toMatchObject({ color: t.ink.ink, fontFamily: FONTS.semibold });
    expect(screen.queryByTestId("tile-today-2026-11-13")).toBeNull();
    expect(disc("2026-11-15").backgroundColor).toBeUndefined();
    expect(number("2026-11-15")).toMatchObject({ color: t.ink.ink, fontFamily: FONTS.semibold });
    expect(screen.getByTestId("tile-today-2026-11-15")).toHaveStyle({ height: 2, backgroundColor: t.ink.ink });
    // A day neither picked nor today: no disc, 500 in the quiet grey.
    expect(disc("2026-11-14").backgroundColor).toBeUndefined();
    expect(number("2026-11-14")).toMatchObject({ color: t.secondaryText, fontFamily: FONTS.medium });
    // No blue anywhere on the strip.
    for (let d = 9; d <= 15; d++) {
      const date = `2026-11-${String(d).padStart(2, "0")}`;
      expect(blue).not.toContain(disc(date).backgroundColor);
      expect(blue).not.toContain(number(date).color);
    }
  });

  // Round 80 (the founder, 1 Dec: "why is the back button yellow colour to refer to today's date??"): the ‹ ›' neutral
  // grey button, its arrow in ink, no accent.
  test.each(["light", "dark"] as const)("back to today is the ‹ ›' grey button with an ink arrow in %s", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    draw(WEEK_R9);
    fireEvent.press(screen.getByTestId("tile-2026-11-12"));
    const back = screen.getAllByLabelText("Back to today, Sunday 15 Nov")[0];
    const arrow = screen.getAllByLabelText("Earlier week")[0];
    const look = StyleSheet.flatten(back.props.style);
    const arrows = StyleSheet.flatten(arrow.props.style);
    for (const k of ["width", "height", "borderRadius", "backgroundColor"] as const) expect(look[k]).toBe(arrows[k]);
    // The week sits on its card's grey here, so both take the page's colour there, as `.wk-sw` on a card does.
    expect(look).toMatchObject({ width: 32, height: 32, borderRadius: 10, backgroundColor: t.ink.bg });
    expect(within(back).UNSAFE_getByType(BackToTodayGlyph).props.color).toBe(t.ink.ink);
  });

  test.each(["light", "dark"] as const)("the strip and the day's single lines in %s", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    draw(WEEK_R9);
    expect(screen.getByText("Sun")).toHaveStyle({ color: t.ink.ink });
    expect(screen.getByText("Mon")).toHaveStyle({ color: t.secondaryText });
    expect(screen.getByTestId("tile-mark-2026-11-15")).toHaveStyle({ backgroundColor: THEME[scheme].ink.surface });
    const deck = idOf("Review the pricing deck");
    // `.pri-b` on `--surface` in the look's words (#caf0f8 for Expenses' in dark), the title in ink, the ring in
    // `--shf-tick`.
    expect(screen.getByTestId(`todo-${deck}-badge`)).toHaveStyle({ backgroundColor: t.ink.surface });
    expect(within(screen.getByTestId(`todo-${deck}-badge`)).getByText("High priority")).toHaveStyle({
      color: lookInk(EXPENSES_LOOK, scheme).accentInk,
    });
    expect(screen.getByText("Review the pricing deck")).toHaveStyle({ color: t.ink.ink });
    expect(screen.getByTestId(`todo-${deck}-ring`)).toHaveStyle({ borderColor: SHELF[scheme].tick });
    // Friday's done ones: To-do's orange (the dark peach in dark) with the page's colour for the tick, struck through.
    fireEvent.press(screen.getByTestId("tile-2026-11-13"));
    const retro = idOf("Sprint retro");
    const fill = scheme === "dark" ? lookInk(TODO_LOOK, "dark").accent : TICK_FILL;
    expect(screen.getByTestId(`todo-${retro}-ring`)).toHaveStyle({ backgroundColor: fill, borderColor: fill });
    expect(screen.getByText("Sprint retro")).toHaveStyle({
      color: t.secondaryText,
      textDecorationLine: "line-through",
    });
  });

  // Round 58: "Overdue" in words is one red everywhere (`--c-over-ink`): the set's heading as the summary's count.
  test.each(["light", "dark"] as const)("Overdue's heading in the late red in %s", (scheme) => {
    act(() => setAppearance(scheme));
    draw(WEEK_CARD);
    fireEvent.press(screen.getByTestId("summary-overdue"));
    expect(within(screen.getByTestId("day-set-head")).getByText("Overdue")).toHaveStyle({
      color: SHELF[scheme].lateInk,
    });
  });

  test.each(["light", "dark"] as const)("revision 8's tiles, checklist and summary in %s", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    const look = lookInk(EXPENSES_LOOK, scheme);
    draw(WEEK_CARD);
    // On the card's grey a tile is the page's colour; the summary's counts on `--surface` in their colours.
    expect(screen.getByTestId("tile-2026-11-14")).toHaveStyle({ backgroundColor: t.ink.bg });
    expect(screen.getByTestId("summary-overdue")).toHaveStyle({ backgroundColor: t.ink.surface });
    expect(within(screen.getByTestId("summary")).getByText("You have")).toHaveStyle({ color: t.ink.ink });
    // The board's size and weight (`.tdsum`, round 89: the design system's Heading): 17/24, the words Regular, the counts
    // SemiBold; Overdue's count in the late red (`--c-over-ink`, round 58: #b22020 light, #f87171 dark), a count to come in
    // the app's ink.
    const type = { fontSize: 17, lineHeight: 24, letterSpacing: -0.1 };
    expect(within(screen.getByTestId("summary")).getByText("You have")).toHaveStyle({
      ...type,
      fontFamily: FONTS.regular,
    });
    expect(screen.getByText("1 overdue item")).toHaveStyle({
      ...type,
      fontFamily: FONTS.semibold,
      color: SHELF[scheme].lateInk,
    });
    expect(screen.getByText("4 due today")).toHaveStyle({ ...type, fontFamily: FONTS.semibold, color: look.accentInk });
    fireEvent.press(screen.getByTestId("tile-2026-11-13"));
    const retro = idOf("Sprint retro");
    expect(screen.getByTestId(`todo-${retro}-tick`)).toHaveStyle({ backgroundColor: look.accent });
    // One still to do: an empty ring in `--tick-ring`.
    const fix = idOf("Fix the login bug on Android");
    expect(screen.getByTestId(`todo-${fix}-tick`)).toHaveStyle({ borderColor: t.tickRing });
    expect(StyleSheet.flatten(screen.getByTestId(`todo-${fix}-tick`).props.style).backgroundColor).toBeUndefined();
  });
});
