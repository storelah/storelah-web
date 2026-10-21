// The P0 number views (T30b) drawn from the shared sample data (templates/sample.ts through preview-data.ts, the same
// loaders a web template preview runs), and checked against the very shared functions the web components call: the
// native view must say what the web says for the same data.
import { fireEvent, render, screen, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { formatValue, shortNumber, shortValue } from "@storelah/shared/format";
import { parsePageFilters } from "@storelah/shared/records/filters";
import type { ComponentType, ConfigOf } from "@storelah/shared/registry/components";
import { chipFilterParams, toggleChip } from "@storelah/shared/render/filter-chips";
import { GOAL_PERIOD, goalPace, goalStatus } from "@storelah/shared/render/goal";
import { LEADERBOARD_PERIOD, leaderLabel } from "@storelah/shared/render/leaderboard";
import { streakBest, streakChip, streakDayName } from "@storelah/shared/render/streak";
import { compareChip, SUMMARY_PREVIOUS } from "@storelah/shared/render/summary";
import { dueBadge } from "@storelah/shared/render/due";
import { upcomingDayText } from "@storelah/shared/render/upcoming";
import {
  previewFilterChips,
  previewGoal,
  previewLeaderboard,
  previewStreak,
  previewSummary,
  previewTables,
  previewUpcoming,
  type PreviewTable,
} from "@storelah/shared/templates/preview-data";
import { sampleRecords } from "@storelah/shared/templates/sample";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { APP_THEMES } from "@storelah/shared/theme/palettes";

import { GLANCE_ROWS, GlanceContext } from "@/renderer/glance";
import { VIEWS, type Collection, type RenderCtx } from "@/renderer/views";
import { COLORS } from "@/ui/tokens";

// The form and table views reach the API client (adding entries, loading more rows); the session cookie is stubbed.
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const TODAY = "2026-10-16";
const select = (...values: string[]) => ({
  choices: values.map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })),
});

const spec = {
  app: { name: "Home", slug: "home", description: "", icon: "home", iconColor: "blue" },
  collections: [
    {
      key: "bills",
      label: "Bills",
      fields: [
        { key: "due", label: "Due", type: "date", options: {} },
        { key: "payee", label: "Payee", type: "text", options: {} },
        { key: "amount", label: "Amount", type: "currency", options: { currency: "MYR" } },
        { key: "category", label: "Category", type: "select", options: select("food", "rent", "fun") },
        { key: "status", label: "Status", type: "select", options: select("due", "paid") },
      ],
    },
    {
      key: "water",
      label: "Water",
      fields: [
        { key: "day", label: "Day", type: "date", options: {} },
        { key: "ml", label: "Amount", type: "number", options: { unit: "ml" } },
      ],
    },
  ],
} as unknown as Pick<TemplateSpec, "app" | "collections">;

const tables = previewTables(spec, sampleRecords(spec, TODAY), TODAY);
const bills = tables.get("bills")!;
const water = tables.get("water")!;

function ctxFor<C>(t: PreviewTable, config: C, over: Partial<RenderCtx<C>> = {}): RenderCtx<C> {
  const col = { ...t.col, createdAt: t.col.createdAt.toISOString() } as unknown as Collection;
  return {
    componentId: "c1",
    slug: "home",
    title: "My card",
    config,
    col,
    today: TODAY,
    colors: undefined,
    field: (k) => (k ? col.fields.find((x) => x.key === k) : undefined),
    filters: [],
    f: [],
    ...over,
  };
}

function draw<K extends ComponentType>(
  type: K,
  data: unknown,
  ctx: RenderCtx<ConfigOf<K>>,
  wrapper?: React.ComponentType<{ children: React.ReactNode }>,
) {
  const { Render } = VIEWS[type] as unknown as { Render: (p: { data: unknown; ctx: unknown }) => React.ReactNode };
  return render(<Render data={data} ctx={ctx} />, { wrapper });
}

/** Draws a view as Home's top sheet does. */
const Glance = ({ children }: { children: React.ReactNode }) => (
  <GlanceContext.Provider value>{children}</GlanceContext.Provider>
);

const field = (t: PreviewTable, key: string) => t.col.fields.find((f) => f.key === key)!;

describe("summary_card", () => {
  it("draws the shortened figure and the shared comparison chip, with no aggregate · period footnote", () => {
    const config: ConfigOf<"summary_card"> = {
      collection: "bills",
      label: "Spent",
      aggregate: "sum",
      field: "amount",
      period: "month",
      compare: "previous",
      goodDirection: "down",
    };
    const data = { value: 12_345.5, previous: 10_000 };
    draw("summary_card", data, ctxFor(bills, config));
    expect(screen.getByText(shortValue(data.value, field(bills, "amount")).short)).toBeOnTheScreen();
    const chip = compareChip(data.value, data.previous, "down");
    expect(screen.getByText(chip.text)).toBeOnTheScreen();
    expect(chip.tone).toBe("bad");
    expect(screen.getByText(new RegExp(`^vs ${SUMMARY_PREVIOUS.month} `))).toBeOnTheScreen();
    expect(screen.queryByText(/^sum · /)).toBeNull();
  });

  it("leaves the comparison out for all time and draws the sample figure", () => {
    const config: ConfigOf<"summary_card"> = { collection: "bills", label: "Bills", aggregate: "count", period: "all" };
    const data = previewSummary(bills, config, TODAY);
    draw("summary_card", data, ctxFor(bills, config));
    expect(screen.getByTestId("summary-value")).toHaveTextContent(shortNumber(data.value).short);
    expect(screen.queryByTestId("summary-delta")).toBeNull();
    expect(screen.queryByText("count · all time")).toBeNull();
  });

  it("shows the period as a small hint only when the title does not name it", () => {
    const config: ConfigOf<"summary_card"> = {
      collection: "bills",
      label: "Spent",
      aggregate: "sum",
      field: "amount",
      period: "month",
    };
    const data = { value: 120, previous: null };
    draw("summary_card", data, ctxFor(bills, config, { title: "Total spent" }));
    expect(screen.getByTestId("summary-period")).toHaveTextContent("This month");
    screen.unmount();
    draw("summary_card", data, ctxFor(bills, config, { title: "Spent this month" }));
    expect(screen.queryByTestId("summary-period")).toBeNull();
  });

  it("draws New as a neutral chip with no arrow when there is no previous period", () => {
    const config: ConfigOf<"summary_card"> = {
      collection: "bills",
      label: "Spent",
      aggregate: "sum",
      field: "amount",
      period: "month",
      compare: "previous",
      goodDirection: "down",
    };
    draw("summary_card", { value: 809, previous: 0 }, ctxFor(bills, config, { title: "Spent this month" }));
    expect(screen.getByTestId("summary-delta")).toHaveTextContent("New");
    expect(screen.queryByText(/▲|▼/)).toBeNull();
    expect(compareChip(809, 0, "down").tone).toBe("neutral");
  });
});

describe("summary_card on a glance", () => {
  const config: ConfigOf<"summary_card"> = {
    collection: "bills",
    label: "Spent",
    aggregate: "sum",
    field: "amount",
    period: "month",
    compare: "previous",
    goodDirection: "down",
  };
  const glance = (data: { value: number; previous: number | null }, over: Partial<ConfigOf<"summary_card">> = {}) =>
    draw("summary_card", data, ctxFor(bills, { ...config, ...over }, { title: "Spent this month" }), Glance);

  it("puts the trend in the corner as the percentage only, coloured by meaning: spending up is red", () => {
    glance({ value: 112, previous: 100 });
    expect(screen.getByTestId("trend-pct")).toHaveTextContent("12%");
    expect(screen.getByTestId("glance-trend-up")).toBeOnTheScreen();
    expect(screen.getByTestId("trend-pct")).toHaveStyle({ color: COLORS.bad });
    expect(screen.getByTestId("stat-value")).toHaveTextContent(shortValue(112, field(bills, "amount")).short);
    // No chip, no "vs last month" line, no period hint.
    expect(screen.queryByTestId("summary-delta")).toBeNull();
    expect(screen.queryByText(/^vs /)).toBeNull();
    expect(screen.queryByTestId("summary-period")).toBeNull();
  });

  it("mirrors the arrow for a fall: red when a rise is good, green when lower is better", () => {
    glance({ value: 2, previous: 3 }, { goodDirection: "up" });
    expect(screen.getByTestId("glance-trend-down")).toBeOnTheScreen();
    expect(screen.getByTestId("trend-pct")).toHaveTextContent("33%");
    expect(screen.getByTestId("trend-pct")).toHaveStyle({ color: COLORS.bad });
    screen.unmount();
    glance({ value: 2, previous: 3 });
    expect(screen.getByTestId("glance-trend-down")).toBeOnTheScreen();
    expect(screen.getByTestId("trend-pct")).toHaveStyle({ color: COLORS.ok });
  });

  it("hides the trend when the previous period is 0 or missing, never saying New", () => {
    glance({ value: 809, previous: 0 });
    expect(screen.queryByTestId("trend-indicator")).toBeNull();
    expect(screen.queryByText("New")).toBeNull();
    screen.unmount();
    glance({ value: 809, previous: null });
    expect(screen.queryByTestId("trend-indicator")).toBeNull();
    screen.unmount();
    glance({ value: 809, previous: 700 }, { compare: undefined });
    expect(screen.queryByTestId("trend-indicator")).toBeNull();
  });
});

describe("streak", () => {
  it("draws the run, the best, the chip and 14 dots with today ringed, from the sample data", () => {
    const config: ConfigOf<"streak"> = { collection: "water", label: "hydration", field: "ml", min: 1500 };
    const data = previewStreak(water, config, TODAY);
    draw("streak", data, ctxFor(water, config));
    expect(screen.getByText(String(data.streak.current))).toBeOnTheScreen();
    expect(screen.getAllByText(streakBest(data.streak)).length).toBeGreaterThan(0);
    const chip = streakChip(data.streak, TODAY);
    if (chip) expect(screen.getByText(chip.text)).toBeOnTheScreen();
    expect(screen.getByText(`${formatValue(1500, field(water, "ml"))} or more a day`)).toBeOnTheScreen();
    expect(data.days).toHaveLength(14);
    const met = data.days.filter((d) => d.met).length;
    expect(screen.getByLabelText(`Last 14 days: ${met} of 14 counted`)).toBeOnTheScreen();
    expect(screen.getByTestId("streak-today")).toBeOnTheScreen();
    expect(screen.getByText(streakDayName(data.days[0].day))).toBeOnTheScreen();
  });

  it("nudges to log today while a streak is alive, and says so when there never was one", () => {
    const config: ConfigOf<"streak"> = { collection: "water" };
    const days = [{ day: TODAY, met: false }];
    const { unmount } = draw(
      "streak",
      { streak: { current: 4, best: 9, lastDay: "2026-10-15" }, days, today: TODAY },
      ctxFor(water, config),
    );
    expect(screen.getByText("Log today")).toBeOnTheScreen();
    expect(screen.getByLabelText("4 days. Best 9 days")).toBeOnTheScreen();
    unmount();
    draw("streak", { streak: { current: 0, best: 0, lastDay: null }, days, today: TODAY }, ctxFor(water, config));
    expect(screen.getByText("No streak yet: start today")).toBeOnTheScreen();
    expect(screen.queryByText("Log today")).toBeNull();
  });
});

describe("goal", () => {
  const base: ConfigOf<"goal"> = {
    collection: "bills",
    aggregate: "sum",
    field: "amount",
    period: "month",
    target: 5000,
  };

  it.each(["bar", "ring", "gauge"] as const)("as a %s says the shared verdict and remainder", (style) => {
    const config = { ...base, style };
    const data = previewGoal(bills, config, TODAY);
    draw("goal", data, ctxFor(bills, config));
    const status = goalStatus(data.value, config.target, "up", goalPace(config, data.pace));
    if (status.verdict) expect(screen.getByText(status.verdict)).toBeOnTheScreen();
    expect(screen.getByText(GOAL_PERIOD.month)).toBeOnTheScreen();
    const label = screen.getByTestId("goal-body").props.accessibilityLabel as string;
    expect(label).toContain(`${Math.round(status.ratio * 100)}%`);
  });

  it('says no period beside a title that names it, no label the title already says, and no "to go"', () => {
    const config: ConfigOf<"goal"> = {
      ...base,
      aggregate: "count",
      period: "week",
      target: 4,
      style: "ring",
      label: "Workouts",
    };
    draw("goal", { value: 2, pace: null }, ctxFor(bills, config, { title: "Workouts this week" }));
    expect(screen.getByText("Workouts this week")).toBeOnTheScreen();
    expect(screen.queryByText(GOAL_PERIOD.week)).toBeNull();
    expect(screen.queryByText("Workouts")).toBeNull();
    expect(screen.queryByText(/to go/)).toBeNull();
    expect(screen.getByText("of 4")).toBeOnTheScreen();
  });

  it("keeps a label that adds something beside a plain title", () => {
    const config: ConfigOf<"goal"> = {
      ...base,
      aggregate: "count",
      period: "week",
      target: 14,
      style: "ring",
      label: "Check-ins",
    };
    draw("goal", { value: 2, pace: null }, ctxFor(bills, config, { title: "This week" }));
    expect(screen.getByText("Check-ins")).toBeOnTheScreen();
    // The title "This week" is the only "This week" on the card.
    expect(screen.getAllByText(GOAL_PERIOD.week)).toHaveLength(1);
  });

  // Regression: the figure and its target were one single-line Text, so a half-width tile (or Home at a large text
  // size) cut "RM 4.9K / RM 12K" to "RM 4.9…", which reads as RM 4.90.
  it.each(["bar", "ring", "gauge"] as const)("as a %s never clips the figure: the target wraps under it", (style) => {
    const config: ConfigOf<"goal"> = { ...base, style, target: 12_000 };
    const amount = field(bills, "amount");
    const data = { value: 4900, pace: null };
    const { unmount } = draw("goal", data, ctxFor(bills, config));
    const figure = screen.getByTestId("goal-value");
    expect(figure.props.children).toBe(shortValue(4900, amount).short);
    // One line on the app page, but shrunk to fit rather than cut.
    expect(figure.props.numberOfLines).toBe(1);
    expect(figure.props.adjustsFontSizeToFit).toBe(true);
    const sep = style === "bar" ? "/" : "of";
    expect(screen.getByTestId("goal-target").props.children).toBe(`${sep} ${shortValue(12_000, amount).short}`);
    expect(StyleSheet.flatten(screen.getByTestId("goal-figure").props.style)).toMatchObject({ flexWrap: "wrap" });
    unmount();
    // On Home's glance (no fitting mid-fade) the figure has no line cap at all, so it wraps whole.
    draw("goal", data, ctxFor(bills, config), Glance);
    expect(screen.getByTestId("goal-value").props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId("goal-value").props.adjustsFontSizeToFit).toBe(false);
  });

  it("a limit gone over turns red and says how far over", () => {
    const config: ConfigOf<"goal"> = { ...base, direction: "down", pace: false, target: 1000 };
    draw("goal", { value: 1500, pace: null }, ctxFor(bills, config));
    expect(goalStatus(1500, 1000, "down", null).verdict).toBe("Over limit");
    expect(screen.getByText("Over limit")).toBeOnTheScreen();
    const over = `${shortValue(500, field(bills, "amount")).short} over`;
    // Matched on the spoken label: the visible text's currency space is normalised away by the text matcher.
    expect(screen.getByTestId("goal-body").props.accessibilityLabel).toContain(over);
  });
});

describe("leaderboard", () => {
  it("ranks the sample's groups largest first with the shared labels", () => {
    const config: ConfigOf<"leaderboard"> = {
      collection: "bills",
      groupBy: "category",
      aggregate: "sum",
      field: "amount",
      limit: 3,
    };
    const points = previewLeaderboard(bills, config, TODAY);
    expect(points.length).toBeGreaterThan(0);
    draw("leaderboard", points, ctxFor(bills, config));
    expect(screen.getByText(LEADERBOARD_PERIOD.all)).toBeOnTheScreen();
    points.forEach((p, i) => {
      const row = within(screen.getByTestId(`leader-${i}`));
      expect(row.getByText(String(i + 1))).toBeOnTheScreen();
      expect(row.getByText(leaderLabel(p.label))).toBeOnTheScreen();
    });
  });

  it("says when there is nothing to rank", () => {
    draw("leaderboard", [], ctxFor(bills, { collection: "bills", groupBy: "category", aggregate: "count" }));
    expect(screen.getByText("No entries yet.")).toBeOnTheScreen();
  });
});

describe("upcoming", () => {
  const config: ConfigOf<"upcoming"> = {
    collection: "bills",
    dateField: "due",
    titleField: "payee",
    subtitleField: "amount",
    statusField: "status",
    doneValue: "paid",
  };

  const NOW = `${TODAY}T10:00`;

  it("lists what is due with the shared due badges and dates", () => {
    const rows = [
      {
        id: "a",
        title: "Landlord",
        date: "2026-10-12",
        time: null,
        status: "due",
        overdue: true,
        total: 3,
        subtitle: 1800,
      },
      { id: "b", title: "Grocer", date: TODAY, time: "09:30", status: "due", overdue: false, total: 3 },
      { id: "c", title: "", date: "2026-10-30", time: null, status: null, overdue: false, total: 3 },
    ];
    draw("upcoming", rows, ctxFor(bills, config, { now: NOW }));
    // The head counts the late ones: 4 days ago, and 09:30 today seen at 10:00.
    expect(screen.getByText("2 overdue")).toBeOnTheScreen();
    for (const r of rows) {
      const row = within(screen.getByTestId(`upcoming-${r.id}`));
      expect(row.getByText(dueBadge(NOW, r)!.label)).toBeOnTheScreen();
    }
    expect(screen.getByText("4d ago")).toBeOnTheScreen();
    // 09:30 today, seen at 10:00: half an hour late.
    expect(within(screen.getByTestId("upcoming-b")).getByText("30m ago")).toBeOnTheScreen();
    expect(screen.getByText("14d left")).toBeOnTheScreen();
    expect(screen.getByText("Untitled")).toBeOnTheScreen();
    expect(screen.getByText(new RegExp(`Due · ${upcomingDayText(TODAY)}, 09:30`))).toBeOnTheScreen();
    // Soft hairlines between the rows, none after the last.
    expect(screen.getByTestId("upcoming-a-divider")).toBeOnTheScreen();
    expect(screen.getByTestId("upcoming-b-divider")).toBeOnTheScreen();
    expect(screen.queryByTestId("upcoming-c-divider")).toBeNull();
  });

  it("on a glance puts the overdue count in the corner and lists plain rows: the subtitle (else status) · when", () => {
    const rows = [
      {
        id: "a",
        title: "Landlord",
        date: "2026-10-12",
        time: null,
        status: "due",
        overdue: true,
        total: 2,
        subtitle: 1800,
      },
      { id: "b", title: "Grocer", date: TODAY, time: "17:30", status: "due", overdue: false, total: 2 },
    ];
    draw("upcoming", rows, ctxFor(bills, config, { now: NOW }), Glance);
    const late = dueBadge(NOW, rows[0])!;
    const soon = dueBadge(NOW, rows[1])!;
    expect(screen.getByTestId("status-badge")).toHaveTextContent("1 overdue");
    const sub = shortValue(1800, field(bills, "amount")).short;
    expect(screen.getByText(`${sub} · ${late.label}`)).toBeOnTheScreen();
    expect(screen.getByText(`Due · ${soon.label}`)).toBeOnTheScreen();
    expect(screen.getByLabelText(`Grocer, Due, ${soon.a11y}`)).toBeOnTheScreen();
    // No coloured pills inside the card: the when is plain words, and the only badge is the corner's.
    expect(screen.queryByText(late.label)).toBeNull();
    expect(screen.queryByText(/^Next /)).toBeNull();
  });

  it("on a glance lists the first two rows only; the app page lists them all", () => {
    const rows = ["a", "b", "c"].map((id, i) => ({
      id,
      title: `Bill ${id}`,
      date: `2026-10-2${i}`,
      time: null,
      status: "due",
      overdue: false,
      total: 3,
    }));
    const { unmount } = draw("upcoming", rows, ctxFor(bills, config, { now: NOW }), Glance);
    expect(GLANCE_ROWS).toBe(2);
    expect(screen.getByTestId("upcoming-a")).toBeOnTheScreen();
    expect(screen.getByTestId("upcoming-b")).toBeOnTheScreen();
    expect(screen.queryByTestId("upcoming-c")).toBeNull();
    unmount();
    draw("upcoming", rows, ctxFor(bills, config, { now: NOW }));
    expect(screen.getByTestId("upcoming-c")).toBeOnTheScreen();
  });

  it("on a glance leaves the corner empty when nothing is late", () => {
    const rows = [{ id: "b", title: "Grocer", date: TODAY, time: "17:30", status: "due", overdue: false, total: 1 }];
    draw("upcoming", rows, ctxFor(bills, config, { now: NOW }), Glance);
    expect(screen.queryByTestId("status-badge")).toBeNull();
    expect(screen.queryByText(/overdue|^Next /)).toBeNull();
  });

  it("draws the sample's rows and says all caught up when nothing is due", () => {
    const rows = previewUpcoming(bills, config, TODAY);
    const { unmount } = draw("upcoming", rows, ctxFor(bills, config));
    for (const r of rows) expect(screen.getByTestId(`upcoming-${r.id}`)).toBeOnTheScreen();
    unmount();
    draw("upcoming", [], ctxFor(bills, config));
    expect(screen.getByText("All caught up. Nothing due.")).toBeOnTheScreen();
  });

  it("reads on a colour card", () => {
    draw("upcoming", [], ctxFor(bills, { ...config, card: "color" }, { colors: APP_THEMES.blue.chart }));
    const card = StyleSheet.flatten(screen.getByTestId("card-c1").props.style);
    expect(card.backgroundColor).toBe(APP_THEMES.blue.chart[0]);
    expect(StyleSheet.flatten(screen.getByText("My card").props.style).color).toBe(COLORS.accentInk);
  });
});

describe("filter_chips", () => {
  const config: ConfigOf<"filter_chips"> = { collection: "bills", field: "category" };
  const data = previewFilterChips(bills, config);

  it("draws All and every choice with its sample count", () => {
    draw("filter_chips", data, ctxFor(bills, config));
    const total = Object.values(data.counts ?? {}).reduce((a, b) => a + b, 0);
    expect(screen.getByRole("button", { name: `All, ${total} entries` })).toBeOnTheScreen();
    for (const c of data.choices) {
      const n = data.counts?.[c.value] ?? 0;
      expect(
        screen.getByRole("button", { name: `${c.label}, ${n} ${n === 1 ? "entry" : "entries"}` }),
      ).toBeOnTheScreen();
    }
    expect(screen.getByTestId("chip-category-all").props.accessibilityState.selected).toBe(true);
  });

  it("a tap writes the shared chip params to the route and turns the chip on at once", () => {
    const setFilters = jest.fn();
    const f = ["water.ml:1", "category:rent"];
    const ctx = ctxFor(bills, config, { f, setFilters });
    ctx.filters = parsePageFilters(f, [ctx.col]);
    draw("filter_chips", data, ctx);
    expect(screen.getByTestId("chip-category-rent").props.accessibilityState.selected).toBe(true);
    const activate = (id: string) =>
      fireEvent(screen.getByTestId(id), "accessibilityAction", { nativeEvent: { actionName: "activate" } });

    activate("chip-category-food");
    const next = toggleChip(["rent"], "food", data.choices.length);
    expect(setFilters).toHaveBeenLastCalledWith(chipFilterParams(f, "bills", "category", next));
    expect(setFilters.mock.lastCall[0]).toEqual(["water.ml:1", "bills.category:rent", "bills.category:food"]);
    expect(screen.getByTestId("chip-category-food").props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId("chip-category-all").props.accessibilityState.selected).toBe(false);

    activate("chip-category-all");
    expect(setFilters).toHaveBeenLastCalledWith(["water.ml:1"]);
    expect(screen.getByTestId("chip-category-all").props.accessibilityState.selected).toBe(true);
  });

  it("without a route to write to the chips draw but take no input", () => {
    draw("filter_chips", { choices: data.choices }, ctxFor(bills, { ...config, counts: false }));
    expect(screen.getByRole("button", { name: "All" }).props.accessibilityState.disabled).toBe(true);
  });
});
