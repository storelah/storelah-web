// The P1 chart views (T31): chart, funnel and burndown drawn from the shared sample data (the loaders a web template
// preview runs) through victory-native / Skia mocks, checked against the shared functions the web components call,
// and the pure chart model (series, ticks, readouts, the VoiceOver summary) on its own.
import { act, render, screen } from "@testing-library/react-native";
import { Area, Bar, BarGroup, Line, StackedBar } from "victory-native";

import { compactValue, shortNumber, shortValue } from "@storelah/shared/format";
import type { ComponentType, ConfigOf } from "@storelah/shared/registry/components";
import { burndownSeries, burndownVerdict } from "@storelah/shared/render/burndown";
import { donutCenterValue } from "@storelah/shared/render/donut";
import { funnelConversion, funnelTint as tint } from "@storelah/shared/render/funnel";
import {
  previewBurndown,
  previewChart,
  previewFunnel,
  previewTables,
  type PreviewTable,
} from "@storelah/shared/templates/preview-data";
import { sampleRecords } from "@storelah/shared/templates/sample";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { CHART_SCHEME, DEFAULT_SERIES, ON_COLOR_SERIES } from "@storelah/shared/theme/chart";

import {
  axisLabels,
  burndownSummary,
  chartModel,
  chartSummary,
  funnelBands,
  funnelSummary,
  pieSlices,
  readouts,
  tickIndices,
  type Fmt,
} from "@/renderer/charts/model";
import { CHART_DARK } from "@/renderer/charts/ink";
import { GlanceContext } from "@/renderer/glance";
import { VIEWS, type Collection, type RenderCtx } from "@/renderer/views";
import { setAppearance } from "@/ui/appearance";
import { THEME, ThemeInkProvider } from "@/ui/tokens";

// The form and table views in the same map reach the API client; the session cookie is stubbed.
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
        { key: "stage", label: "Stage", type: "select", options: select("lead", "call", "offer", "won") },
      ],
    },
  ],
} as unknown as Pick<TemplateSpec, "app" | "collections">;

const bills = previewTables(spec, sampleRecords(spec, TODAY), TODAY).get("bills")!;
const amount = bills.col.fields.find((f) => f.key === "amount")!;
const money: Fmt = (n) => shortValue(n, amount);

function ctxFor<C>(t: PreviewTable, config: C, over: Partial<RenderCtx<C>> = {}): RenderCtx<C> {
  const col = { ...t.col, createdAt: t.col.createdAt.toISOString() } as unknown as Collection;
  return {
    componentId: "c1",
    slug: "home",
    title: "My chart",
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

function draw<K extends ComponentType>(type: K, data: unknown, ctx: RenderCtx<ConfigOf<K>>) {
  const { Render } = VIEWS[type] as unknown as { Render: (p: { data: unknown; ctx: unknown }) => React.ReactNode };
  return render(<Render data={data} ctx={ctx} />);
}

const lastProps = (mock: unknown) => {
  const calls = (mock as jest.Mock).mock.calls;
  return calls[calls.length - 1][0];
};

beforeEach(() => jest.clearAllMocks());

describe("chart", () => {
  const bar: ConfigOf<"chart"> = {
    collection: "bills",
    kind: "bar",
    x: { field: "category", bucket: "value" },
    y: { aggregate: "sum", field: "amount" },
  };

  it("draws one series of bars in the default blue and a text summary, with no aggregate hint", () => {
    const data = previewChart(bills, bar, TODAY);
    draw("chart", data, ctxFor(bills, bar));
    expect(screen.queryByText(/sum of amount/)).toBeNull();
    const props = lastProps(Bar);
    expect(props.color).toBe(DEFAULT_SERIES[0]);
    expect(props.points.map((p: { yValue: number }) => p.yValue)).toEqual(data.series.map((s) => s.value));
    const summary = chartSummary(chartModel(bar, data, DEFAULT_SERIES), money);
    expect(summary).toMatch(/^Bar chart of \d+ buckets?: highest /);
    expect(screen.getByLabelText(summary)).toBeOnTheScreen();
  });

  it("draws on colour in white, from the app's own colours otherwise", () => {
    const data = previewChart(bills, bar, TODAY);
    draw("chart", data, ctxFor(bills, { ...bar, card: "color" }, { colors: ["#7c3aed", "#a78bfa"] }));
    expect(lastProps(Bar).color).toBe(ON_COLOR_SERIES[0]);
    jest.clearAllMocks();
    draw("chart", data, ctxFor(bills, bar, { colors: ["#7c3aed", "#a78bfa"] }));
    expect(lastProps(Bar).color).toBe("#7c3aed");
  });

  it("stacks a split bar chart, one colour per series, named by a legend", () => {
    const config: ConfigOf<"chart"> = { ...bar, x: { field: "due", bucket: "month" }, series: "category" };
    const data = previewChart(bills, config, TODAY);
    expect(data.grouped?.series.length).toBeGreaterThan(1);
    draw("chart", data, ctxFor(bills, config));
    const props = lastProps(StackedBar);
    expect(props.colors).toEqual(data.grouped!.series.map((_, k) => DEFAULT_SERIES[k]));
    for (const s of data.grouped!.series) expect(screen.getByText(s.label)).toBeOnTheScreen();
    expect(screen.queryByText(/sum of amount/)).toBeNull();
    expect(screen.getByLabelText(/^Stacked bar chart of \d+ series/)).toBeOnTheScreen();
  });

  it("sets grouped bars side by side and draws split lines one each", () => {
    const grouped: ConfigOf<"chart"> = {
      ...bar,
      x: { field: "due", bucket: "month" },
      series: "category",
      stack: "grouped",
    };
    draw("chart", previewChart(bills, grouped, TODAY), ctxFor(bills, grouped));
    const n = previewChart(bills, grouped, TODAY).grouped!.series.length;
    expect(BarGroup.Bar).toHaveBeenCalledTimes(n);
    const lines: ConfigOf<"chart"> = { ...grouped, kind: "line", stack: undefined };
    jest.clearAllMocks();
    draw("chart", previewChart(bills, lines, TODAY), ctxFor(bills, lines));
    expect(Line).toHaveBeenCalledTimes(n);
    expect(Area).not.toHaveBeenCalled();
  });

  it("draws a pie as a ring with the total and each slice's share", () => {
    const config: ConfigOf<"chart"> = { ...bar, kind: "pie" };
    const data = previewChart(bills, config, TODAY);
    draw("chart", data, ctxFor(bills, config));
    const slices = pieSlices(chartModel(config, data, DEFAULT_SERIES), DEFAULT_SERIES).filter((s) => s.amount > 0);
    for (const s of slices) expect(screen.getByText(s.label)).toBeOnTheScreen();
    const total = slices.reduce((t, s) => t + s.amount, 0);
    expect(screen.getByTestId("pie-total")).toHaveTextContent(donutCenterValue(total, amount));
    // Sized to fit the hole, so neither line grows with Dynamic Type.
    expect(screen.getByTestId("pie-total").props.allowFontScaling).toBe(false);
    expect(screen.getByTestId("pie-total-label").props.allowFontScaling).toBe(false);
    expect(screen.getByLabelText(/^Pie chart: /)).toBeOnTheScreen();
  });

  it("puts a total in the pie's hole only for a sum or a count", () => {
    const count: ConfigOf<"chart"> = { ...bar, kind: "pie", y: { aggregate: "count" } };
    const counted = previewChart(bills, count, TODAY);
    draw("chart", counted, ctxFor(bills, count));
    const entries = counted.series.reduce((t, s) => t + s.value, 0);
    expect(screen.getByTestId("pie-total")).toHaveTextContent(String(entries));
    expect(screen.getByTestId("pie-total")).not.toHaveTextContent(/RM/);
    screen.unmount();
    const avg: ConfigOf<"chart"> = { ...bar, kind: "pie", y: { aggregate: "avg", field: "amount" } };
    draw("chart", previewChart(bills, avg, TODAY), ctxFor(bills, avg));
    expect(screen.queryByTestId("pie-total")).toBeNull();
    expect(screen.queryByText("total")).toBeNull();
  });

  it("says so when there is nothing to draw", () => {
    draw("chart", { series: [] }, ctxFor(bills, bar));
    expect(screen.getByText("No data yet.")).toBeOnTheScreen();
    expect(screen.queryByTestId("chart-body")).toBeNull();
  });
});

describe("funnel", () => {
  const config: ConfigOf<"funnel"> = { collection: "bills", stage: "stage", aggregate: "count" };

  it("draws a band and a label per stage in choice order, the conversion hint and a summary", () => {
    const stages = previewFunnel(bills, config, TODAY);
    expect(stages.map((s) => s.label)).toEqual(["Lead", "Call", "Offer", "Won"]);
    draw("funnel", stages, ctxFor(bills, config));
    stages.forEach((s, i) => {
      expect(screen.getByTestId(`stage-${i}`)).toHaveTextContent(
        new RegExp(`^${s.label}${shortNumber(s.value).short}`),
      );
    });
    const hint = funnelConversion(stages);
    if (hint) expect(screen.getByText(hint)).toBeOnTheScreen();
    expect(screen.getByLabelText(funnelSummary(stages, shortNumber))).toBeOnTheScreen();
  });

  it("formats a sum with its field, and is empty with nothing in any stage", () => {
    const sum: ConfigOf<"funnel"> = { ...config, aggregate: "sum", field: "amount" };
    const stages = [
      { label: "Lead", value: 1200 },
      { label: "Won", value: 300 },
    ];
    draw("funnel", stages, ctxFor(bills, sum));
    expect(screen.getByText(money(1200).short)).toBeOnTheScreen();
    expect(screen.getByText("25% reach Won")).toBeOnTheScreen();
    draw("funnel", [{ label: "Lead", value: 0 }], ctxFor(bills, sum));
    expect(screen.getByText("Nothing in any stage yet.")).toBeOnTheScreen();
  });
});

describe("burndown", () => {
  const config: ConfigOf<"burndown"> = {
    collection: "bills",
    field: "amount",
    dateField: "due",
    budget: 2000,
    period: "month",
  };

  it("draws what is left, the shared verdict, both lines and a summary", () => {
    const data = previewBurndown(bills, config, TODAY);
    draw("burndown", data, ctxFor(bills, config));
    const { pace, spent } = burndownSeries(config.budget, data.range, TODAY, data.days);
    const verdict = burndownVerdict(pace, config.budget, (v) => money(v).short);
    expect(screen.getByText(verdict)).toBeOnTheScreen();
    expect(screen.getByTestId("burndown-left")).toHaveTextContent(money(Math.abs(pace.left)).short);
    expect(screen.getByText(`${money(config.budget).short} budget`)).toBeOnTheScreen();
    expect(screen.getByLabelText(burndownSummary(pace, config.budget, spent, verdict, money))).toBeOnTheScreen();
    expect(Line).toHaveBeenCalledTimes(2);
    expect(Area).toHaveBeenCalledTimes(1);
  });

  it("turns red and says by how much once over budget", () => {
    const range = { from: "2026-10-01", to: "2026-11-01" };
    const days = [{ day: "2026-10-02", count: 1, value: 900 }];
    const over = { ...config, budget: 500 };
    draw("burndown", { range, days }, ctxFor(bills, over));
    expect(screen.getByText(`Over by ${money(400).short}`)).toBeOnTheScreen();
    expect(screen.getByText(`over budget · ${money(900).short} spent`)).toBeOnTheScreen();
    const actual = lastProps(Line).points.map((p: { yValue: number | null }) => p.yValue);
    // The running total stops at today: later days have not happened.
    expect(actual[15]).toBe(900);
    expect(actual[16]).toBeNull();
  });
});

describe("burndown in each scheme", () => {
  afterEach(() => act(() => setAppearance("system")));

  it.each(["light", "dark"] as const)("draws the even pace and an over-budget line in the %s scheme", (scheme) => {
    act(() => setAppearance(scheme));
    const config: ConfigOf<"burndown"> = {
      collection: "bills",
      field: "amount",
      dateField: "due",
      budget: 500,
      period: "month",
    };
    const range = { from: "2026-10-01", to: "2026-11-01" };
    const days = [{ day: "2026-10-02", count: 1, value: 900 }];
    const { Render } = VIEWS.burndown as unknown as { Render: (p: { data: unknown; ctx: unknown }) => React.ReactNode };
    render(
      <ThemeInkProvider>
        <Render data={{ range, days }} ctx={ctxFor(bills, config)} />
      </ThemeInkProvider>,
    );
    const colors = (Line as unknown as jest.Mock).mock.calls.map(([p]) => p.color);
    expect(colors).toContain(THEME[scheme].ink.bad);
    expect(colors).toContain((scheme === "dark" ? CHART_DARK : CHART_SCHEME.light).reference);
  });
});

describe("burndown on a glance", () => {
  const config: ConfigOf<"burndown"> = {
    collection: "bills",
    field: "amount",
    dateField: "due",
    budget: 3000,
    period: "month",
  };
  const range = { from: "2026-10-01", to: "2026-11-01" };
  const glance = (days: { day: string; count: number; value: number }[], budget = 3000) => {
    const { Render } = VIEWS.burndown as unknown as { Render: (p: { data: unknown; ctx: unknown }) => React.ReactNode };
    return render(
      <GlanceContext.Provider value>
        <Render data={{ range, days }} ctx={ctxFor(bills, { ...config, budget })} />
      </GlanceContext.Provider>,
    );
  };

  it("puts the verdict badge in the corner, what is left with ' left', and one spent-of line", () => {
    glance([{ day: "2026-10-02", count: 1, value: 53 }]);
    expect(screen.getByTestId("status-badge")).toHaveTextContent("On track");
    expect(screen.getByTestId("stat-value")).toHaveTextContent(`${money(2947).short} left`);
    const amount = bills.col.fields.find((f) => f.key === "amount");
    expect(screen.getByTestId("burndown-line")).toHaveTextContent(
      `${compactValue(53, amount)} spent of ${compactValue(3000, amount)}`,
    );
    // No budget amount in the corner, no chip, no "left · spent" caption.
    expect(screen.queryByText(`${money(3000).short} budget`)).toBeNull();
    expect(screen.queryByText(/ · .* spent$/)).toBeNull();
    expect(screen.getByTestId("glance-plot", { includeHiddenElements: true })).toBeTruthy();
  });

  it("says over budget in a red badge", () => {
    glance([{ day: "2026-10-02", count: 1, value: 900 }], 500);
    expect(screen.getByTestId("status-badge")).toHaveTextContent(`Over by ${money(400).short}`);
    expect(screen.getByTestId("stat-value")).toHaveTextContent(`${money(400).short} over`);
  });
});

describe("chart model", () => {
  it("labels every bucket up to six, then evenly spaced ones", () => {
    expect(tickIndices(0)).toEqual([]);
    expect(tickIndices(4)).toEqual([0, 1, 2, 3]);
    expect(tickIndices(31)).toEqual([0, 6, 12, 18, 24, 30]);
  });

  it("names days short on the axis and in full in a readout", () => {
    const { full, short } = axisLabels(["2026-10-14", "2026-10-15"]);
    expect(short).toEqual(["Wed", "Thu"]);
    expect(full).toEqual(["Wed, 14 Oct", "Thu, 15 Oct"]);
    expect(axisLabels(["food"]).short).toEqual(["food"]);
  });

  it("reads a press out with every series named when there are several", () => {
    const model = chartModel(
      { collection: "b", kind: "bar", x: { field: "c", bucket: "value" }, y: { aggregate: "count" }, series: "s" },
      {
        series: [],
        grouped: {
          labels: ["a"],
          series: [
            { key: "x", label: "X", values: [3] },
            { key: "y", label: "Y", values: [1200] },
          ],
        },
      },
      DEFAULT_SERIES,
    );
    expect(readouts(model, shortNumber)).toEqual([`a · X 3 · Y ${shortNumber(1200).full}`]);
  });

  it("fades the funnel's colour stage by stage and narrows each band to the next", () => {
    const bands = funnelBands(
      [
        { label: "A", value: 10 },
        { label: "B", value: 5 },
        { label: "C", value: 0 },
      ],
      "#2563eb",
      false,
    );
    expect(bands.map((b) => b.color)).toEqual(["#2563eb", tint("#2563eb", 0.7), tint("#2563eb", 0.4)]);
    expect(bands.map((b) => [b.top, b.bottom])).toEqual([
      [1, 0.5],
      [0.5, 0.08],
      [0.08, 0.08],
    ]);
    expect(bands.map((b) => b.share)).toEqual(["100%", "50%", "0%"]);
    expect(funnelBands([{ label: "A", value: 1 }], "#2563eb", true)[0].color).toBe("rgba(255,255,255,0.95)");
    expect(tint("rgb(1,2,3)", 0.5)).toBe("rgb(1,2,3)");
  });
});
