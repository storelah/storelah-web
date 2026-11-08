// The widget view: each kind composed from the generic blocks, on Home's glance and on the app page, from hand-made
// WidgetData the way the server sends it, read through the real derive functions (@storelah/shared/widgets/derive).
// Formatting comes from the field's options (fmtFor): no kind knows a currency or a unit.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Text as SvgText } from "react-native-svg";

import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import type { WidgetData } from "@storelah/shared/widgets/data";

import { GlanceContext } from "@/renderer/glance";
import { overviewComponents, STACK_GAP, stacksCards } from "@/renderer/Renderer";
import { VIEWS, type Collection, type RenderCtx } from "@/renderer/views";
import { fmtFor } from "@/renderer/widgets/format";
import { COLORS } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const TODAY = "2026-10-21"; // a Wednesday
const NOW = `${TODAY}T10:00`;

const choices = (...values: string[]) => ({
  choices: values.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1).replace(/_/g, " ") })),
});
const fld = (key: string, type: string, options: Record<string, unknown> = {}) => ({
  id: `f-${key}`,
  key,
  label: key,
  type,
  options,
  required: false,
  description: "",
  position: 0,
});
const collection = (key: string, dateFieldKey: string | null, fields: ReturnType<typeof fld>[]) =>
  ({
    id: `col-${key}`,
    appId: "a1",
    key,
    label: key,
    description: "",
    dateFieldKey,
    position: 0,
    recordCount: 0,
    createdAt: "2026-10-01T00:00:00Z",
    fields,
  }) as unknown as Collection;

const expenses = collection("expenses", "date", [
  fld("date", "date"),
  fld("item", "text"),
  fld("amount", "currency", { currency: "MYR" }),
  fld("category", "select", choices("food", "transport", "bills")),
  fld("payment", "select", {
    choices: [
      { value: "cash", label: "Cash" },
      { value: "ewallet", label: "E-wallet" },
    ],
  }),
]);
const tasks = collection("tasks", "due", [
  fld("title", "text"),
  fld("due", "datetime"),
  fld("done", "boolean"),
  fld("done_at", "datetime"),
]);
const workouts = collection("workouts", "date", [
  fld("date", "date"),
  fld("name", "text"),
  fld("muscle_group", "select", choices("chest", "back")),
  fld("duration", "number", { unit: "min" }),
]);
const lifts = collection("lifts", "date", [
  fld("date", "date"),
  fld("exercise", "text"),
  fld("muscle_group", "select", choices("chest", "back", "legs")),
  fld("sets", "number"),
  fld("reps", "number"),
  fld("weight", "number", { unit: "kg" }),
]);

function ctxFor(col: Collection, config: WidgetConfig, title = "Card"): RenderCtx<WidgetConfig> {
  return {
    componentId: "w1",
    slug: "app",
    title,
    config,
    col,
    today: TODAY,
    now: NOW,
    field: (k) => (k ? col.fields.find((x) => x.key === k) : undefined),
    filters: [],
    f: [],
  };
}

let client: QueryClient;
function draw(col: Collection, config: WidgetConfig, data: WidgetData, opts: { home?: boolean; title?: string } = {}) {
  const { Render } = VIEWS.widget as unknown as { Render: (p: { data: unknown; ctx: unknown }) => ReactNode };
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <GlanceContext.Provider value={!!opts.home}>{children}</GlanceContext.Provider>
    </QueryClientProvider>
  );
  return render(<Render data={data} ctx={ctxFor(col, config, opts.title)} />, { wrapper: Wrapper });
}

afterEach(() => client?.clear());

/** An SVG text a chart drew (bar labels and values), by testID. */
const svgText = (testID: string) =>
  screen.UNSAFE_root.findAll((n) => n.props.testID === testID && n.type === SvgText)[0];
/** Lays a chart out at a phone card's width (it draws once it knows its width). */
const layout = (testID: string, width = 329) =>
  fireEvent(screen.getByTestId(testID), "layout", { nativeEvent: { layout: { width, height: 100, x: 0, y: 0 } } });

const day = (n: number) => {
  const d = new Date(`${TODAY}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

describe("fmtFor", () => {
  it("writes a field's numbers without empty cents, from its own currency or unit", () => {
    const money = fmtFor({ type: "currency", options: { currency: "MYR" } });
    expect(money.full(1284)).toMatch(/^RM\s1,284$/);
    expect(money.full(9.5)).toMatch(/^RM\s9\.50$/);
    expect(money.whole(96.77)).toMatch(/^RM\s97$/);
    expect(money.bare(120)).toBe("120");
    expect(fmtFor({ type: "number", options: { unit: "min" } }).full(48)).toBe("48 min");
    expect(fmtFor(undefined).full(12)).toBe("12");
  });
});

describe("total", () => {
  const cfg: WidgetConfig = {
    collection: "expenses",
    kind: "total",
    aggregate: "sum",
    field: "amount",
    period: "month",
    compare: "previous",
    goodDirection: "down",
    status: "trend",
    limit: 3000,
    home: { order: 1, caption: ["of_limit", "days_left"] },
    page: { title: "{month}", unit: " spent", caption: ["of_limit", "left", "days_left"] },
  };
  const data: WidgetData = {
    kind: "total",
    value: 1284,
    previous: 1189,
    range: { from: "2026-10-01", to: "2026-11-01" },
    count: 30,
  };

  it("an empty period says Nothing yet beside its real zero, with or without a limit", () => {
    const empty: WidgetData = {
      kind: "total",
      value: 0,
      previous: null,
      range: { from: "2026-10-01", to: "2026-11-01" },
      count: 0,
    };
    draw(expenses, cfg, empty, { home: true, title: "Spent this month" });
    expect(screen.getByTestId("stat-value")).toHaveTextContent("RM 0");
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
  });

  it("with no limit, an empty period says Nothing yet too", () => {
    const empty: WidgetData = {
      kind: "total",
      value: 0,
      previous: null,
      range: { from: "2026-10-01", to: "2026-11-01" },
      count: 0,
    };
    const { limit: _l, ...noLimit } = cfg;
    void _l;
    draw(expenses, { ...noLimit, home: { order: 1 } }, empty, { home: true, title: "Spent this month" });
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
  });

  it("on Home: the figure, spending up in red and the budget bar, with no line under it", () => {
    draw(expenses, cfg, data, { home: true, title: "Spent this month" });
    expect(screen.getByText("Spent this month")).toBeOnTheScreen();
    expect(screen.getByTestId("stat-value")).toHaveTextContent("RM 1,284");
    expect(screen.getByTestId("trend-pct")).toHaveStyle({ color: COLORS.bad });
    expect(screen.getByTestId("glance-trend-up")).toBeOnTheScreen();
    expect(screen.getByTestId("progress-bar")).toBeOnTheScreen();
    // The bar already draws the share of the budget: nothing under it says it again.
    expect(screen.queryByTestId("stat-subtitle")).toBeNull();
  });

  it("on the page: the month as its title, ' spent' after the figure and what is left", () => {
    draw(expenses, cfg, data, { title: "Spent this month" });
    expect(screen.getByText("October")).toBeOnTheScreen();
    expect(screen.getByTestId("stat-value")).toHaveTextContent("RM 1,284 spent");
    expect(screen.getByTestId("stat-subtitle")).toHaveTextContent("of RM 3,000 · RM 1,716 left · 10 days left");
  });

  it("says how far over the budget a month went", () => {
    draw(expenses, cfg, { ...data, value: 3500 }, { title: "Spent this month" });
    expect(screen.getByTestId("stat-subtitle")).toHaveTextContent("of RM 3,000 · RM 500 over · 10 days left");
  });

  it("keeps a real zero but says Nothing yet in place of the bar for an empty month, with no trend", () => {
    draw(expenses, cfg, { ...data, value: 0, previous: null, count: 0 }, { home: true });
    expect(screen.getByTestId("stat-value")).toHaveTextContent("RM 0");
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
    expect(screen.queryByTestId("trend-indicator")).toBeNull();
  });
});

describe("daily_bars", () => {
  const cfg: WidgetConfig = {
    collection: "expenses",
    kind: "daily_bars",
    aggregate: "sum",
    field: "amount",
    days: 7,
    limit: 3000,
    status: "per_day_limit",
    home: { order: 2, valueLabels: "today", height: 72 },
  };

  it("says the daily limit in the corner and labels the last bar Today", () => {
    draw(
      expenses,
      cfg,
      {
        kind: "daily_bars",
        days: [
          { day: TODAY, count: 1, value: 34 },
          { day: day(-1), count: 2, value: 150 },
        ],
      },
      { home: true, title: "Last 7 days" },
    );
    expect(screen.getByTestId("status-note")).toHaveTextContent("RM 97/day");
    layout("bar-chart");
    expect(svgText("bar-label-6").props.children).toBe("Today");
    expect(svgText("bar-label-5").props.children).toBe("Tue");
    // Over the RM 97 limit: red; only today's bar carries its value.
    expect(svgText("bar-value-6").props.children).toBe("34");
    expect(svgText("bar-value-5")).toBeUndefined();
  });

  it("draws no bars for a week without entries", () => {
    draw(expenses, cfg, { kind: "daily_bars", days: [] }, { home: true });
    expect(screen.getByTestId("bar-chart-empty")).toHaveTextContent("Nothing yet");
    expect(screen.queryByTestId("bar-0")).toBeNull();
  });
});

describe("group_share", () => {
  const cfg: WidgetConfig = {
    collection: "expenses",
    kind: "group_share",
    groupBy: "category",
    aggregate: "sum",
    field: "amount",
    period: "month",
  };

  it("lists the top groups by their choice labels with amounts and shares", () => {
    draw(expenses, cfg, {
      kind: "group_share",
      groups: [
        { label: "food", value: 512 },
        { label: "transport", value: 304 },
      ],
      total: 816,
    });
    expect(screen.getByText("Food")).toBeOnTheScreen();
    expect(screen.getByText("RM 512")).toBeOnTheScreen();
    expect(screen.getByText("Transport")).toBeOnTheScreen();
  });

  it("says Nothing yet without groups", () => {
    draw(expenses, cfg, { kind: "group_share", groups: [], total: 0 });
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
  });

  it("with lastEntry, says how long ago each group's last entry was", () => {
    draw(
      lifts,
      {
        collection: "lifts",
        kind: "group_share",
        groupBy: "muscle_group",
        aggregate: "sum",
        field: "sets",
        period: "month",
        lastEntry: true,
      },
      {
        kind: "group_share",
        groups: [
          { label: "Chest", value: 38, count: 9, last: day(-2) },
          { label: "Legs", value: 9, count: 2, last: day(-11) },
        ],
        total: 47,
      },
    );
    expect(screen.getByTestId("category-note-1")).toHaveTextContent("11 days ago");
    expect(screen.getByLabelText("Legs, 9, 11 days ago")).toBeOnTheScreen();
  });

  it("ranked by count, lists the most frequent with how often and what they came to", () => {
    draw(
      expenses,
      {
        collection: "expenses",
        kind: "group_share",
        groupBy: "item",
        aggregate: "sum",
        field: "amount",
        period: "month",
        rank: "count",
      },
      {
        kind: "group_share",
        groups: [
          { label: "GrabFood", value: 268, count: 9, last: TODAY },
          { label: "Teh tarik", value: 25.2, count: 9, last: TODAY },
          { label: "Kopi", value: 8, count: 2, last: TODAY },
        ],
        total: 301.2,
      },
      { title: "Adds up" },
    );
    expect(screen.getAllByTestId(/^group-\d$/)).toHaveLength(3);
    expect(screen.getByText("Teh tarik")).toBeOnTheScreen();
    expect(screen.getAllByText("9 times")).toHaveLength(2);
    expect(screen.getByText("twice")).toBeOnTheScreen();
    expect(screen.getByText("RM 25.20")).toBeOnTheScreen();
    expect(screen.queryByTestId("category-bars")).toBeNull();
  });
});

describe("progress", () => {
  const cfg: WidgetConfig = {
    collection: "lifts",
    kind: "progress",
    groupBy: "exercise",
    aggregate: "max",
    field: "weight",
    detailField: "reps",
    home: { order: 2, weeks: 12 },
    page: { weeks: 12 },
  };
  const data: WidgetData = {
    kind: "progress",
    lines: [
      {
        group: "Bench press",
        count: 6,
        points: [
          { week: "2026-10-05", value: 50, detail: 8 },
          { week: "2026-10-12", value: 52.5, detail: 8 },
          { week: "2026-10-19", value: 55, detail: 8 },
        ],
      },
      { group: "Squat", count: 3, points: [{ week: "2026-10-19", value: 80, detail: 6 }] },
    ],
  };

  it("on Home: the latest heaviest with its reps, the group in the corner, a line", () => {
    draw(lifts, cfg, data, { home: true, title: "Heaviest set" });
    expect(screen.getByTestId("stat-value")).toHaveTextContent("55 kg × 8");
    expect(screen.getByTestId("status-note")).toHaveTextContent("Bench press");
    expect(screen.queryByTestId("progress-choices")).toBeNull();
    expect(screen.getByText("This week")).toBeOnTheScreen();
    expect(screen.getByLabelText("Heaviest set, Bench press: 55 kg × 8 lately, 55 kg at best")).toBeOnTheScreen();
  });

  it("on the page: chips for the most-logged, a tap switches the line", () => {
    draw(lifts, cfg, data, { title: "Heaviest set" });
    expect(screen.queryByTestId("status-note")).toBeNull();
    fireEvent.press(screen.getByTestId("choice-Squat"));
    expect(screen.getByTestId("stat-value")).toHaveTextContent("80 kg × 6");
  });

  it("says Nothing yet without a line", () => {
    draw(lifts, cfg, { kind: "progress", lines: [] }, { home: true });
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
  });
});

describe("cost_per_use", () => {
  const cfg: WidgetConfig = {
    collection: "lifts",
    kind: "cost_per_use",
    cost: 200,
    currency: "MYR",
    period: "month",
    dayLabel: "visits",
  };

  it("divides the cost by the days used, the visits under it", () => {
    draw(lifts, cfg, { kind: "cost_per_use", used: 16 }, { title: "Cost per visit" });
    expect(screen.getByTestId("stat-value")).toHaveTextContent(/^RM\s12\.50$/);
    expect(screen.getByTestId("stat-subtitle")).toHaveTextContent("16 visits");
  });

  it("before the first visit, the cost itself and No visits yet", () => {
    draw(lifts, cfg, { kind: "cost_per_use", used: 0 }, { title: "Cost per visit" });
    expect(screen.getByTestId("stat-value")).toHaveTextContent(/^RM\s200$/);
    expect(screen.getByTestId("stat-subtitle")).toHaveTextContent("No visits yet");
  });
});

describe("entries", () => {
  const cfg: WidgetConfig = {
    collection: "expenses",
    kind: "entries",
    titleField: "item",
    metaFields: ["category", "payment"],
    trailingField: "amount",
    groupByDay: true,
    page: { rows: 20, bare: true },
  };
  const rows = [
    {
      id: "r1",
      seq: 2,
      source: "voice",
      data: { date: TODAY, item: "Nasi lemak", amount: 9.5, category: "food", payment: "cash" },
    },
    {
      id: "r2",
      seq: 1,
      source: "voice",
      data: { date: day(-1), item: "Grab", amount: 14, category: "transport", payment: "ewallet" },
    },
  ];

  it("groups the page's rows under day headings, each with its detail line and amount", () => {
    draw(expenses, cfg, { kind: "entries", rows, total: 2 }, { title: "Recent transactions" });
    const headings = screen.getAllByTestId("section-header").map((h) => h.props.children);
    expect(JSON.stringify(headings)).toContain("Today");
    expect(JSON.stringify(headings)).toContain("Yesterday");
    expect(screen.getByText("Nasi lemak")).toBeOnTheScreen();
    expect(screen.getByText("Food · Cash")).toBeOnTheScreen();
    expect(screen.getByText("RM 9.50")).toBeOnTheScreen();
    expect(screen.getByText("Transport · E-wallet")).toBeOnTheScreen();
  });

  it("adds the related count to the detail line", () => {
    draw(
      workouts,
      {
        collection: "workouts",
        kind: "entries",
        titleField: "name",
        metaFields: ["muscle_group"],
        trailingField: "duration",
        related: { collection: "lifts", label: "exercises" },
        page: { rows: 10, bare: true },
      },
      {
        kind: "entries",
        rows: [
          {
            id: "w1",
            seq: 1,
            source: "voice",
            data: { date: TODAY, name: "Push day", muscle_group: "chest", duration: 48 },
          },
        ],
        total: 1,
        related: { [TODAY]: 6 },
      },
      { title: "Recent workouts" },
    );
    expect(screen.getByText("Recent workouts")).toBeOnTheScreen();
    expect(screen.getByText("Chest · 6 exercises")).toBeOnTheScreen();
    expect(screen.getByText("48 min")).toBeOnTheScreen();
  });

  it("says Nothing yet without entries", () => {
    draw(expenses, cfg, { kind: "entries", rows: [], total: 0 });
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
  });
});

const items = [
  { id: "t1", title: "Renew road tax", due: day(-1), time: null, done: false, doneAt: null },
  { id: "t2", title: "Standup", due: TODAY, time: "09:00", done: false, doneAt: null },
  { id: "t3", title: "Call TNB", due: TODAY, time: null, done: false, doneAt: null },
  { id: "t4", title: "Book dentist", due: day(1), time: "09:30", done: false, doneAt: null },
  { id: "t5", title: "Old one", due: day(-2), time: null, done: true, doneAt: `${day(-2)}T03:00:00Z` },
];

describe("open_items", () => {
  const cfg: WidgetConfig = {
    collection: "tasks",
    kind: "open_items",
    titleField: "title",
    dueField: "due",
    doneField: "done",
    status: "overdue",
    home: { order: 1, rows: 3, unit: " left" },
    page: false,
  };

  it("on Home: the overdue badge, what is left and the next three, overdue first", () => {
    draw(
      tasks,
      cfg,
      { kind: "open_items", items: items.filter((i) => !i.done), total: 4, any: true },
      { home: true, title: "Today" },
    );
    expect(screen.getByTestId("status-badge")).toHaveTextContent("1 overdue");
    expect(screen.getByTestId("stat-value")).toHaveTextContent("4 left");
    const rows = screen.getAllByTestId(/^task-t\d$/).map((r) => r.props.testID);
    expect(rows).toEqual(["task-t1", "task-t2", "task-t3"]);
    expect(screen.getByText("Renew road tax")).toBeOnTheScreen();
    expect(screen.getByText("Yesterday")).toBeOnTheScreen();
  });

  it("is not drawn on the app page (page: false)", () => {
    draw(tasks, cfg, { kind: "open_items", items: items.filter((i) => !i.done), total: 4, any: true });
    expect(screen.toJSON()).toBeNull();
  });

  it("counts every open to-do, past the rows the server sends, less a tick not read back yet", () => {
    const open = items.filter((i) => !i.done);
    draw(
      tasks,
      cfg,
      { kind: "open_items", items: [{ ...open[0], done: true }, ...open.slice(1)], total: 73, any: true },
      { home: true },
    );
    expect(screen.getByTestId("stat-value")).toHaveTextContent("72 left");
  });

  it("says All done with nothing open in a table that has to-dos, Nothing yet in an empty one", () => {
    draw(tasks, cfg, { kind: "open_items", items: [], total: 0, any: true }, { home: true });
    expect(screen.getByText("All done")).toBeOnTheScreen();
    screen.unmount();
    draw(tasks, cfg, { kind: "open_items", items: [], total: 0, any: false }, { home: true });
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
  });

  it("hides the badge when nothing is overdue", () => {
    draw(tasks, cfg, { kind: "open_items", items: items.slice(1, 3), total: 2, any: true }, { home: true });
    expect(screen.queryByTestId("status-badge")).toBeNull();
  });
});

describe("open_items over today, and the longest waiting", () => {
  const today: WidgetConfig = {
    collection: "tasks",
    kind: "open_items",
    titleField: "title",
    dueField: "due",
    doneField: "done",
    doneAtField: "done_at",
    period: "today",
    home: { order: 1, rows: 3, unit: " left" },
    page: false,
  };

  it("rolls the overdue in with where it came from, in grey, and no red count", () => {
    draw(
      tasks,
      today,
      { kind: "open_items", items: items.slice(0, 3), total: 3, any: true },
      { home: true, title: "Today" },
    );
    expect(screen.queryByTestId("status-badge")).toBeNull();
    expect(screen.getByTestId("stat-value")).toHaveTextContent("3 left");
    expect(screen.getByText("from yesterday")).toBeOnTheScreen();
    expect(screen.getByText("9:00")).toBeOnTheScreen();
    expect(screen.queryByText("Yesterday")).toBeNull();
    // Due today without a time: the card already says today.
    expect(within(screen.getByTestId("task-t3")).queryByText("Today")).toBeNull();
  });

  const waiting: WidgetConfig = {
    collection: "tasks",
    kind: "open_items",
    titleField: "title",
    dueField: "due",
    doneField: "done",
    doneAtField: "done_at",
    waitingDays: 7,
    page: { rows: 3 },
  };

  it("lists the longest waiting, each with how long ago it was added, and no figure", () => {
    const old = [
      { ...items[3], added: "2026-10-08T02:00:00Z" },
      { ...items[0], added: "2026-09-28T02:00:00Z" },
    ];
    draw(tasks, waiting, { kind: "open_items", items: old, total: 2, any: true }, { title: "Putting off" });
    expect(screen.getByText("Putting off")).toBeOnTheScreen();
    expect(screen.queryByTestId("stat-value")).toBeNull();
    const rows = screen.getAllByTestId(/^task-t\d$/).map((r) => r.props.testID);
    expect(rows).toEqual(["task-t1", "task-t4"]);
    expect(screen.getByText("added 23 days ago")).toBeOnTheScreen();
    expect(screen.getByText("added 13 days ago")).toBeOnTheScreen();
  });

  it("draws no card while nothing has waited that long", () => {
    draw(tasks, waiting, { kind: "open_items", items: [], total: 0, any: true }, { title: "Putting off" });
    expect(screen.toJSON()).toBeNull();
  });
});

describe("item_board", () => {
  const cfg: WidgetConfig = {
    collection: "tasks",
    kind: "item_board",
    titleField: "title",
    dueField: "due",
    doneField: "done",
    doneAtField: "done_at",
    page: { bare: true },
  };
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    globalThis.fetch = fetchMock;
  });

  it("shows Today with the overdue rolled in (no red count), This week and Later, then Done", () => {
    const later = { id: "t6", title: "Renew passport", due: day(12), time: null, done: false, doneAt: null };
    const someday = { id: "t7", title: "Fix the wardrobe door", due: null, time: null, done: false, doneAt: null };
    draw(
      tasks,
      cfg,
      { kind: "item_board", items: [...items, later, someday], total: 6, any: true },
      { title: "Tasks" },
    );
    expect(screen.queryByTestId("board-overdue")).toBeNull();
    const today = within(screen.getByTestId("board-today"));
    expect(today.getByText("Renew road tax")).toBeOnTheScreen();
    expect(today.getByText("from yesterday")).toBeOnTheScreen();
    expect(today.getByText("9:00")).toBeOnTheScreen();
    expect(within(screen.getByTestId("board-week")).getByText("Tomorrow")).toBeOnTheScreen();
    expect(within(screen.getByTestId("board-later")).getByText("Renew passport")).toBeOnTheScreen();
    expect(within(screen.getByTestId("board-undated")).getByText("Fix the wardrobe door")).toBeOnTheScreen();
    expect(screen.getAllByTestId("section-header").map((h) => (h.props.children as unknown[])[0])).toEqual([
      "Today",
      "This week",
      "Later",
      "No date",
    ]);
    fireEvent.press(screen.getByText("Done"));
    expect(screen.getByText("Old one")).toBeOnTheScreen();
  });

  it("says All done for To do when every to-do is done", () => {
    const finished = items.map((i) => ({ ...i, done: true, doneAt: i.doneAt ?? "2026-10-21T09:00:00+08:00" }));
    draw(tasks, cfg, { kind: "item_board", items: finished, total: 0, any: true });
    expect(screen.getByText("All done")).toBeOnTheScreen();
  });

  it("says Nothing yet for an empty Done segment", () => {
    draw(tasks, cfg, { kind: "item_board", items: items.filter((i) => !i.done), total: 4, any: true });
    fireEvent.press(screen.getByText("Done"));
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
  });

  it("completes a task from its tick: PATCH with the done flag and when, shown at once", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true, id: "t2", data: {} }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    draw(tasks, cfg, { kind: "item_board", items, total: 4, any: true });
    const row = screen.getByTestId("task-t2");
    await act(async () => fireEvent.press(within(row).getByTestId("task-toggle")));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/records\/t2$/);
    expect(init.method).toBe("PATCH");
    const body = JSON.parse(String(init.body)) as { data: Record<string, unknown>; intent?: string };
    expect(body.intent).toBe("tick");
    expect(body.data.done).toBe(true);
    expect(typeof body.data.done_at).toBe("string");
  });
});

describe("week_bars", () => {
  const cfg: WidgetConfig = {
    collection: "tasks",
    kind: "week_bars",
    aggregate: "count",
    dateField: "done_at",
    period: "week",
    compare: "previous",
    goodDirection: "up",
    status: "trend",
    home: { order: 2, layout: "inline", valueLabels: "none" },
    page: { valueLabels: "all", height: 72 },
  };
  const data: WidgetData = {
    kind: "week_bars",
    days: [
      { day: day(-2), count: 4, value: 0 },
      { day: day(-1), count: 3, value: 0 },
      { day: TODAY, count: 5, value: 0 },
    ],
    previous: 10,
  };

  it("counts the week with the trend in green for more done, M to S labels", () => {
    draw(tasks, cfg, data, { home: true, title: "Done this week" });
    expect(screen.getByTestId("stat-value")).toHaveTextContent("12");
    expect(screen.getByTestId("trend-pct")).toHaveStyle({ color: COLORS.ok });
    expect(svgText("bar-label-0").props.children).toBe("M");
  });

  it("on the page writes a value over each bar", () => {
    draw(tasks, cfg, data);
    layout("bar-chart");
    expect(svgText("bar-value-0").props.children).toBe("4");
  });
});

describe("week_days", () => {
  const cfg: WidgetConfig = {
    collection: "workouts",
    kind: "week_days",
    aggregate: "count",
    period: "week",
    goal: 4,
    status: "streak",
    streakMin: 2,
    home: { order: 1, unit: " workouts" },
  };

  it("says 3 of 4 workouts, the streak badge and seven circles", () => {
    draw(
      workouts,
      cfg,
      {
        kind: "week_days",
        // Two workouts yesterday are one day trained, one circle.
        days: [0, -1, -2].map((n) => ({ day: day(n), count: n === -1 ? 2 : 1, value: 40 })),
        streak: { current: 4, best: 4, lastDay: TODAY },
      },
      { home: true, title: "This week" },
    );
    expect(screen.getByTestId("stat-value")).toHaveTextContent("3 of 4 workouts");
    expect(screen.getByTestId("status-badge")).toHaveTextContent("4-day streak");
    expect(screen.getAllByTestId("day-dot-on")).toHaveLength(3);
    expect(screen.getAllByTestId("day-dot-off")).toHaveLength(4);
  });

  it("with a weekly streak, counts weeks that reached the goal", () => {
    draw(
      lifts,
      { ...cfg, collection: "lifts", status: "week_streak", home: { order: 1, unit: " days" } },
      {
        kind: "week_days",
        days: [0, -1].map((n) => ({ day: day(n), count: 4, value: 4 })),
        streak: { current: 2, best: 4, lastDay: TODAY },
        weeks: { current: 3, best: 5, lastDay: "2026-10-12" },
      },
      { home: true, title: "This week" },
    );
    expect(screen.getByTestId("stat-value")).toHaveTextContent("2 of 4 days");
    expect(screen.getByTestId("status-badge")).toHaveTextContent("3-week streak");
  });

  it("keeps 0 of 4 but no circles and no streak for a table without workouts", () => {
    draw(
      workouts,
      cfg,
      { kind: "week_days", days: [], streak: { current: 0, best: 0, lastDay: null } },
      { home: true },
    );
    expect(screen.getByTestId("stat-value")).toHaveTextContent("0 of 4 workouts");
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
    expect(screen.queryByTestId("status-badge")).toBeNull();
  });
});

describe("heatmap", () => {
  const cfg: WidgetConfig = {
    collection: "workouts",
    kind: "heatmap",
    aggregate: "sum",
    field: "duration",
    compare: "previous",
    goodDirection: "up",
    status: "trend",
    home: { order: 2, weeks: 26, cell: 11, gap: 2 },
    page: { title: "Last 12 weeks", weeks: 12, gap: 3, scale: true },
  };

  it("draws the weeks with a scale on the page", () => {
    draw(
      workouts,
      cfg,
      {
        kind: "heatmap",
        days: [
          { day: TODAY, count: 1, value: 40 },
          { day: day(-3), count: 1, value: 60 },
        ],
      },
      { title: "Last 6 months" },
    );
    expect(screen.getByText("Last 12 weeks")).toBeOnTheScreen();
    expect(screen.getByTestId("heatmap")).toBeOnTheScreen();
  });

  it("on Home, trends over the weeks that fit the card (25 of 26 at 393 pt)", () => {
    // A workout today, and one 27 weeks back: inside the 25 weeks before the 25 shown, outside the 26 before 26.
    const days = [
      { day: TODAY, count: 1, value: 40 },
      { day: day(-7 * 27), count: 1, value: 60 },
    ];
    draw(workouts, cfg, { kind: "heatmap", days }, { home: true, title: "Last 6 months" });
    // Not measured yet: no trend for a span it may not draw.
    expect(screen.queryByTestId("trend-indicator")).toBeNull();
    act(() => {
      fireEvent(screen.getByTestId("heatmap"), "layout", { nativeEvent: { layout: { width: 329, height: 103 } } });
    });
    expect(screen.getByLabelText(/on the 25 weeks before$/)).toBeOnTheScreen();
  });

  it("draws workouts logged without minutes in the lowest shade, not Nothing yet", () => {
    draw(
      workouts,
      cfg,
      {
        kind: "heatmap",
        days: [
          { day: TODAY, count: 1, value: 0 },
          { day: day(-1), count: 1, value: 0 },
        ],
      },
      { title: "Last 6 months" },
    );
    expect(screen.queryByText("Nothing yet")).toBeNull();
    expect(screen.getByLabelText(/2 active days$/)).toBeOnTheScreen();
    act(() => {
      fireEvent(screen.getByTestId("heatmap"), "layout", { nativeEvent: { layout: { width: 329, height: 204 } } });
    });
    // Both days in the lowest shade.
    expect(screen.getAllByTestId("heat-1")).toHaveLength(2);
  });

  it("over the month: a calendar of weekday columns, the days outside it blank, no trend", () => {
    const month: WidgetConfig = {
      collection: "lifts",
      kind: "heatmap",
      aggregate: "sum",
      field: "sets",
      period: "month",
      page: { gap: 3 },
    };
    draw(
      lifts,
      month,
      {
        kind: "heatmap",
        days: [
          { day: TODAY, count: 3, value: 12 },
          { day: "2026-10-01", count: 3, value: 9 },
          { day: "2026-09-30", count: 3, value: 9 },
        ],
      },
      { title: "This month" },
    );
    expect(screen.queryByTestId("trend-indicator")).toBeNull();
    act(() => {
      fireEvent(screen.getByTestId("heatmap"), "layout", { nativeEvent: { layout: { width: 329, height: 260 } } });
    });
    const labels = screen.UNSAFE_root.findAll((n) => n.props.testID === "heatmap-month" && n.type === SvgText).map(
      (n) => n.props.children,
    );
    expect(labels).toEqual(["M", "T", "W", "T", "F", "S", "S"]);
    // 1 to 21 October drawn (the 30 Sep beside them is outside the month): two active, the rest empty.
    expect(screen.getAllByTestId(/^heat-[123]$/)).toHaveLength(2);
    expect(screen.getAllByTestId(/^heat-[0123]$/)).toHaveLength(21);
  });

  it("says Nothing yet with no workouts", () => {
    draw(workouts, cfg, { kind: "heatmap", days: [] }, { home: true });
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
    expect(screen.queryByTestId("heatmap")).toBeNull();
  });
});

describe("top_values", () => {
  const cfg: WidgetConfig = {
    collection: "lifts",
    kind: "top_values",
    groupBy: "exercise",
    aggregate: "max",
    field: "weight",
    recentDays: 30,
    page: { rows: 3 },
  };

  it("lists the bests, heaviest first, with the day and a ↗ for a recent one", () => {
    draw(lifts, cfg, {
      kind: "top_values",
      tops: [
        { group: "Squat", value: 100, day: "2026-08-28" },
        { group: "Bench press", value: 80, day: "2026-10-19" },
        { group: "Deadlift", value: 120, day: "2026-10-12" },
      ],
    });
    expect(screen.getByText("Deadlift")).toBeOnTheScreen();
    expect(screen.getByText("120 kg")).toBeOnTheScreen();
    expect(screen.getByText("19 Oct")).toBeOnTheScreen();
    expect(screen.getAllByTestId("entry-trend-up")).toHaveLength(2);
  });

  it("says Nothing yet without lifts", () => {
    draw(lifts, cfg, { kind: "top_values", tops: [] });
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
  });
});

describe("a widget whose data is another kind's", () => {
  it("is a Problem card, not a crash", () => {
    draw(lifts, { collection: "lifts", kind: "top_values" }, { kind: "heatmap", days: [] }, { title: "Bests" });
    expect(screen.getByTestId("problem-w1")).toBeOnTheScreen();
  });
});

describe("the app page with widgets", () => {
  const bundleOf = (components: { id: string; type: string; config: Record<string, unknown> }[]) =>
    ({ components: components.map((c) => ({ ...c, version: 1, title: c.id, position: 0 })) }) as unknown as Parameters<
      typeof overviewComponents
    >[0];

  it("leaves Home-only widgets off the page and stacks the rest instead of a bento", () => {
    const bundle = bundleOf([
      { id: "open", type: "widget", config: { collection: "tasks", kind: "open_items", page: false } },
      { id: "board", type: "widget", config: { collection: "tasks", kind: "item_board" } },
      { id: "form", type: "form", config: { collection: "tasks" } },
    ]);
    const shown = overviewComponents(bundle);
    expect(shown.map((c) => c.id)).toEqual(["board"]);
    expect(stacksCards(shown)).toBe(true);
    expect(STACK_GAP).toBe(12);
  });

  it("keeps the bento for an app without widgets", () => {
    const shown = overviewComponents(bundleOf([{ id: "s", type: "summary_card", config: { collection: "x" } }]));
    expect(stacksCards(shown)).toBe(false);
  });
});
