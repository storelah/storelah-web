// To-do's week and month (`poc.html` tdWeekCard, tdMonthCard), drawn from Lim's sample on the prototype's Sunday, 15
// November: the tiles and the day picked, folding; the month's badges and a date's lists, one open at a time; a tick
// and its Undo.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native";

import type { BlocksConfig } from "@storelah/shared/registry/types/blocks";
import { previewRecords } from "@storelah/shared/templates/preview-overview";
import { previewBlocks, previewTables, previewCollection } from "@storelah/shared/templates/preview-data";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { MONTH_CARD, TO_DO_SPEC, WEEK_CARD } from "@storelah/shared/templates/todo";
import { limSample, TO_DO_TODAY } from "@storelah/shared/templates/todo-sample";

import { useFlowToast } from "@/features/numbers/FlowToast";
import type { Collection } from "@/renderer/views";

import { drawCards, SLUG } from "../../../test-utils/tree-fixture";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
const mockApiFetch = jest.fn(async (path: string, _init?: RequestInit): Promise<unknown> =>
  path === `/api/apps/${SLUG}` ? { collections: [WORK, wire("personal")] } : { ok: true },
);
jest.mock("@/lib/api/client", () => ({
  ...jest.requireActual("@/lib/api/client"),
  apiFetch: (path: string, init?: RequestInit) => mockApiFetch(path, init),
}));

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
  useFlowToast.getState().clear();
});

describe("the week", () => {
  test("its month and which week it is; each tile says what's still to do in each list, or Free, or All done", () => {
    draw(WEEK_CARD);
    expect(screen.getAllByText("November").length).toBeGreaterThan(0);
    expect(screen.getAllByText("This week").length).toBeGreaterThan(0);
    const tile = (date: string) => within(screen.getByTestId(`tile-${date}`));
    expect(tile("2026-11-09").getByText("Free")).toBeTruthy();
    expect(tile("2026-11-12").getByText("All done")).toBeTruthy();
    expect(tile("2026-11-13").getByText("Work")).toBeTruthy();
    expect(tile("2026-11-13").getByText("1")).toBeTruthy();
    expect(tile("2026-11-15").getByText("Today")).toBeTruthy();
    expect(tile("2026-11-15").getAllByText("2")).toHaveLength(2);
    expect(tile("2026-11-15").getByText("Personal")).toBeTruthy();
    expect(screen.getByLabelText("Today 15: 2 Work, 2 Personal to do")).toBeTruthy();
  });

  test("nothing picked is today, open: Work then Personal, each to-do with its type and its time", () => {
    draw(WEEK_CARD);
    expect(screen.getByLabelText("Today 15th Nov")).toBeTruthy();
    const list = within(screen.getByTestId("day-list"));
    expect(list.getAllByText(/^(Work|Personal)$/).map((t) => t.props.children)).toEqual(["Work", "Personal"]);
    expect(list.getByText("Review the pricing deck")).toBeTruthy();
    expect(list.getAllByText("Task")).toHaveLength(2);
    expect(list.getAllByText("8 pm")).toHaveLength(2);
    expect(list.getByText("9 pm")).toBeTruthy();
    expect(list.getByText("Buy groceries")).toBeTruthy();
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
  });

  test("another week picks nothing; back on this one, today is picked again, open", async () => {
    draw(WEEK_CARD);
    fireEvent.press(screen.getByTestId("tile-2026-11-12"));
    fireEvent.press(screen.getByLabelText("Later week"));
    await waitFor(() => expect(screen.getAllByText("Next week").length).toBeGreaterThan(0));
    for (let d = 16; d <= 22; d++)
      expect(screen.getByTestId(`tile-2026-11-${d}`).props.accessibilityState).toEqual({ selected: false });
    expect(screen.queryByLabelText(/Nov$/)).toBeNull();
    fireEvent.press(screen.getByLabelText("Earlier week"));
    await waitFor(() => expect(screen.getByLabelText("Today 15th Nov")).toBeTruthy());
    expect(screen.queryByLabelText("Thursday 12th Nov")).toBeNull();
    expect(screen.getByText("Review the pricing deck")).toBeTruthy();
  });

  test("a list cut at the rows its read sends a day says how many more are in Data", () => {
    const data = blocks(WEEK_CARD.config) as { pages: Record<string, { reads: Record<string, unknown> }> };
    const page = data.pages["2026-11-09"];
    const read = page.reads.work as { days: { day: string; count: number }[] };
    page.reads.work = { ...read, days: read.days.map((d) => (d.day === TO_DO_TODAY ? { ...d, count: 30 } : d)) };
    draw(WEEK_CARD, data);
    expect(screen.getByText("and 28 more in Data")).toBeTruthy();
  });

  test("a tick marks it done, says Done with Undo, and Undo opens it again", async () => {
    draw(WEEK_CARD);
    const id = idOf("Plan the week");
    fireEvent.press(screen.getByLabelText("Mark done: Plan the week"));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ path: `/api/records/${id}`, body: { data: { done: true }, intent: "tick" } });
    expect(useFlowToast.getState().message).toBe("Done");
    await act(async () => useFlowToast.getState().undo?.());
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
    await waitFor(() => expect(screen.getAllByText("Next week").length).toBeGreaterThan(0));
    fireEvent.press(screen.getByLabelText("Earlier week"));
    await waitFor(() => expect(screen.getByLabelText("Today 15th Nov")).toBeTruthy());
  });
});

describe("the month", () => {
  test("its key, and a badge per list of what's still to do on each date", () => {
    draw(MONTH_CARD);
    expect(screen.getAllByText("This November").length).toBeGreaterThan(0);
    const date = (d: string) => within(screen.getByTestId(`date-${d}`));
    expect(date("2026-11-15").getAllByText("2")).toHaveLength(2);
    expect(date("2026-11-12").queryByText("1")).toBeNull();
    expect(screen.getByLabelText("Monday 16 November: 2 Work, 1 Personal to do")).toBeTruthy();
    expect(screen.getByLabelText("Thursday 12 November: all done")).toBeTruthy();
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
