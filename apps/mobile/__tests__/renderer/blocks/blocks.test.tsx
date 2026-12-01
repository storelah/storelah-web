import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Line, Rect, Text as SvgText } from "react-native-svg";
import { Text } from "react-native";

import { setAppearance } from "@/ui/appearance";
import { COLORS, HEAT_RAMP, PAGE_DARK_INK, SWITCH_ON, ThemeInkProvider, WIDGET } from "@/ui/tokens";

import {
  BarChart,
  CategoryBars,
  DayDots,
  EmptyLine,
  EntryRow,
  Heatmap,
  heatLayout,
  ProgressBar,
  progressRatio,
  SectionHeader,
  Segmented,
  StatCard,
  StatusBadge,
  StatusNote,
  TaskRow,
  TrendIndicator,
} from "@/renderer/blocks";

// The derive module is Stream A's; these stand-ins pin the contract the blocks rely on.
jest.mock("@storelah/shared/widgets/derive", () => ({
  trendOf: (current: number, previous: number | null | undefined, good: "up" | "down" = "up") => {
    if (previous == null || previous === 0 || current === previous) return null;
    const direction = current > previous ? "up" : "down";
    const pct = `${Math.round((Math.abs(current - previous) / previous) * 100)}%`;
    return { direction, pct, tone: direction === good ? "ok" : "bad" };
  },
  barTones: (
    values: number[],
    rule: { kind: "over_limit"; limit: number } | { kind: "timeline"; todayIndex: number },
  ) =>
    values.map((v, i) => {
      if (rule.kind === "timeline") return i > rule.todayIndex || !v ? "stub" : i === rule.todayIndex ? "ink" : "muted";
      return !v ? "stub" : v > rule.limit ? "bad" : "ink";
    }),
  heatColumnsFor: (width: number, cell: number, gap: number) => Math.floor((width + gap) / (cell + gap)),
}));

const activate = (el: ReturnType<typeof screen.getByRole>) =>
  fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "activate" } });

const layout = (testID: string, width: number) =>
  fireEvent(screen.getByTestId(testID, { includeHiddenElements: true }), "layout", {
    nativeEvent: { layout: { width, height: 100 } },
  });

/** The composite svg element with `testID` (its props as given, before react-native-svg processes them). */
const svg = (testID: string) =>
  screen.UNSAFE_root.findAll((n) => n.props.testID === testID && (n.type === Rect || n.type === SvgText))[0];
const svgAll = (testID: string) =>
  screen.UNSAFE_root.findAll((n) => n.props.testID === testID && (n.type === Rect || n.type === SvgText));

const flat = (style: unknown) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

describe("EmptyLine", () => {
  it('says "Nothing yet" by default', () => {
    render(<EmptyLine />);
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
  });
  it("takes its own words", () => {
    render(<EmptyLine text="No tasks" />);
    expect(screen.getByText("No tasks")).toBeOnTheScreen();
  });
});

describe("StatCard", () => {
  it("draws the grey card: surface fill, radius 20, 14/16 inset", () => {
    render(<StatCard title="Spent" value="RM 1" />);
    expect(flat(screen.getByTestId("stat-card").props.style)).toMatchObject({
      backgroundColor: COLORS.surface,
      borderRadius: 20,
      paddingHorizontal: 16,
      paddingVertical: 14,
    });
  });

  it("puts the title, corner status, value with unit, children and subtitle", () => {
    render(
      <StatCard
        title="This week"
        status={<StatusBadge label="4-day streak" tone="ok" />}
        value="3 of 4"
        unit=" workouts"
        subtitle="grey line"
      >
        <EmptyLine text="child" />
      </StatCard>,
    );
    expect(screen.getByText("This week")).toBeOnTheScreen();
    expect(screen.getByText("4-day streak")).toBeOnTheScreen();
    expect(screen.getByTestId("stat-value")).toHaveTextContent("3 of 4 workouts");
    expect(screen.getByText("child")).toBeOnTheScreen();
    expect(screen.getByTestId("stat-subtitle")).toHaveTextContent("grey line");
  });

  it("draws Nothing yet in place of its visual when empty", () => {
    render(
      <StatCard title="T" value="0" empty>
        <EmptyLine text="visual" />
      </StatCard>,
    );
    expect(screen.queryByText("visual")).toBeNull();
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
    expect(screen.getByTestId("stat-value")).toHaveTextContent("0");
  });

  it("drops the card when bare", () => {
    render(<StatCard title="Recent" bare />);
    expect(flat(screen.getByTestId("stat-card").props.style).backgroundColor).toBeUndefined();
  });

  it("reads the full figure when the drawn one is shortened", () => {
    render(<StatCard title="T" value="RM 1.2k" valueFull="RM 1,234.00" />);
    expect(screen.getByLabelText("RM 1,234.00")).toBeOnTheScreen();
  });
});

describe("TrendIndicator", () => {
  it("colours by meaning: spending up is red", () => {
    render(<TrendIndicator current={108} previous={100} goodDirection="down" />);
    expect(screen.getByTestId("trend-pct")).toHaveTextContent("8%");
    expect(flat(screen.getByTestId("trend-pct").props.style).color).toBe(COLORS.bad);
    expect(screen.getByLabelText("Up 8%")).toBeOnTheScreen();
  });

  it("colours by meaning: workouts up are green", () => {
    render(<TrendIndicator current={115} previous={100} label={(t) => `${t.pct} on last period`} />);
    expect(flat(screen.getByTestId("trend-pct").props.style).color).toBe(COLORS.ok);
    expect(screen.getByLabelText("15% on last period")).toBeOnTheScreen();
  });

  it("draws nothing without a previous figure or with a previous 0", () => {
    const { rerender } = render(<TrendIndicator current={5} previous={null} />);
    expect(screen.queryByTestId("trend-indicator")).toBeNull();
    rerender(<TrendIndicator current={5} previous={0} />);
    expect(screen.queryByTestId("trend-indicator")).toBeNull();
  });
});

describe("StatusBadge and StatusNote", () => {
  it("tints the badge at 10 % with its words in the status colour", () => {
    render(<StatusBadge label="1 overdue" tone="bad" />);
    expect(flat(screen.getByTestId("status-badge").props.style).backgroundColor).toBe("rgba(220, 38, 38, 0.10)");
  });
  it("draws the note in grey", () => {
    render(<StatusNote text="RM 97/day" />);
    expect(screen.getByTestId("status-note")).toHaveTextContent("RM 97/day");
  });
});

describe("ProgressBar", () => {
  it("fills value ÷ max in ink on the grey track, 6 pt tall", () => {
    render(<ProgressBar value={1284} max={3000} />);
    expect(flat(screen.getByTestId("progress-bar").props.style)).toMatchObject({
      height: 6,
      backgroundColor: COLORS.line,
    });
    expect(flat(screen.getByTestId("progress-fill").props.style)).toMatchObject({
      backgroundColor: COLORS.ink,
      width: "42.8%",
    });
  });
  it("draws red with the bad tone and clamps", () => {
    render(<ProgressBar value={4000} max={3000} tone="bad" />);
    expect(flat(screen.getByTestId("progress-fill").props.style)).toMatchObject({
      backgroundColor: COLORS.bad,
      width: "100%",
    });
  });
  it("is empty with no max", () => {
    expect(progressRatio(5, 0)).toBe(0);
    expect(progressRatio(-1, 10)).toBe(0);
  });
});

describe("BarChart", () => {
  const LABELS = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Today"];
  const SPEND = [45, 120, 62, 0, 88, 150, 34];

  it("marks bars over the limit red, others ink, a 0 a grey stub, with a dotted limit line", () => {
    render(
      <BarChart
        values={SPEND}
        labels={LABELS}
        limit={97}
        highlight="over_limit"
        valueLabels="today"
        height={72}
        accessibilityLabel="Last 7 days"
      />,
    );
    layout("bar-chart", 329);
    const fills = SPEND.map((_, i) => svg(`bar-${i}`).props.fill);
    expect(fills).toEqual([COLORS.ink, COLORS.bad, COLORS.ink, COLORS.line, COLORS.ink, COLORS.bad, COLORS.ink]);
    expect(svg("bar-3").props.height).toBe(WIDGET.bar.stub);
    const limit = screen.UNSAFE_getAllByType(Line)[0];
    expect(limit.props).toMatchObject({ strokeDasharray: "1 4", stroke: COLORS.ink3 });
    expect(svg("bar-value-0") ?? null).toBeNull();
    expect(svg("bar-value-6")).toBeTruthy();
    expect(svg("bar-label-6").props.fill).toBe(COLORS.ink);
    expect(svg("bar-label-0").props.fill).toBe(COLORS.ink3);
    expect(screen.getByLabelText("Last 7 days")).toBeOnTheScreen();
  });

  it("labels every bar with all, formatted, the over ones red", () => {
    render(
      <BarChart
        values={SPEND}
        labels={LABELS}
        limit={97}
        highlight="over_limit"
        valueLabels="all"
        format={(v) => `v${v}`}
        height={120}
        accessibilityLabel="c"
      />,
    );
    layout("bar-chart", 329);
    expect(svg("bar-value-3")).toBeTruthy();
    expect(svg("bar-value-1").props.fill).toBe(COLORS.bad);
    expect(svg("bar-0").props.width).toBe(WIDGET.bar.width.all);
  });

  it("draws a timeline: past grey, today ink, future stubs, no values on days to come", () => {
    render(
      <BarChart
        values={[4, 3, 5, 0, 0, 0, 0]}
        labels={["M", "T", "W", "T", "F", "S", "S"]}
        todayIndex={2}
        highlight="timeline"
        valueLabels="all"
        height={72}
        accessibilityLabel="Done"
      />,
    );
    layout("bar-chart", 329);
    const fills = [0, 1, 2, 3].map((i) => svg(`bar-${i}`).props.fill);
    expect(fills).toEqual([COLORS.ink3, COLORS.ink3, COLORS.ink, COLORS.line]);
    expect(svg("bar-value-4") ?? null).toBeNull();
    expect(screen.UNSAFE_queryAllByType(Line)).toHaveLength(0);
    // Edge to edge: the first bar starts at 0, the last ends at the width.
    expect(svg("bar-0").props.x).toBe(0);
  });

  it("is a fixed narrow chart inline, drawn before any layout", () => {
    render(
      <BarChart values={[1, 2]} labels={[]} highlight="timeline" layout="inline" height={28} accessibilityLabel="c" />,
    );
    expect(screen.UNSAFE_getAllByType(Rect)).toHaveLength(2);
    expect(svg("bar-0").props.width).toBe(WIDGET.bar.width.inline);
  });

  it("is Nothing yet when every value is 0 or there are none", () => {
    const { rerender } = render(
      <BarChart values={[0, 0, 0]} labels={["a", "b", "c"]} height={56} accessibilityLabel="c" />,
    );
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
    expect(screen.UNSAFE_queryAllByType(Rect)).toHaveLength(0);
    rerender(<BarChart values={[]} labels={[]} height={56} accessibilityLabel="c" emptyText="No spending" />);
    expect(screen.getByText("No spending")).toBeOnTheScreen();
  });
});

describe("DayDots", () => {
  const days = ["M", "T", "W", "T", "F", "S", "S"].map((label, i) => ({ label, done: i < 3, today: i === 2 }));
  it("fills the done days and rings the others, today's label in ink", () => {
    render(<DayDots days={days} />);
    expect(screen.getAllByTestId("day-dot-on", { includeHiddenElements: true })).toHaveLength(3);
    const off = screen.getAllByTestId("day-dot-off", { includeHiddenElements: true });
    expect(off).toHaveLength(4);
    expect(flat(off[0].props.style)).toMatchObject({ borderColor: COLORS.line, width: 28 });
    expect(flat(screen.getByTestId("day-dot-today", { includeHiddenElements: true }).props.style).color).toBe(
      COLORS.ink,
    );
    expect(screen.getByLabelText("W, done, today")).toBeOnTheScreen();
  });
  it("is Nothing yet without days", () => {
    render(<DayDots days={[]} />);
    expect(screen.getByText("Nothing yet")).toBeOnTheScreen();
  });
});

describe("Heatmap", () => {
  const columns = [
    [0, 1, 0, 0, 2, 0, 0],
    [3, 0, 0, 0, 0, 0, 0],
    [1, 2, 3, -1, -1, -1, -1],
  ];
  const months = [
    { col: 0, label: "Aug" },
    { col: 2, label: "Sep" },
  ];

  it("fills columns to the width, green ramp, future days left blank, months on top, with a scale", () => {
    render(
      <Heatmap
        columns={columns}
        months={months}
        fit={{ columns: 3, gap: 3 }}
        scale
        accessibilityLabel="Last 12 weeks"
      />,
    );
    layout("heatmap", 300);
    expect(screen.UNSAFE_getAllByType(Rect)).toHaveLength(17);
    const level3 = svgAll("heat-3");
    expect(level3[0].props.fill).toBe(HEAT_RAMP[3]);
    expect(level3[0].props.width).toBe(98);
    expect(svgAll("heatmap-month")).toHaveLength(2);
    expect(screen.getByTestId("heatmap-scale", { includeHiddenElements: true })).toBeTruthy();
  });

  // Dark mode: an empty day in the dark page's hairline grey and the fullest in its green, so neither glares; the two
  // greens between are the same in both.
  it.each(["light", "dark"] as const)("draws its ramp in %s", (scheme) => {
    act(() => setAppearance(scheme));
    render(
      <ThemeInkProvider>
        <Heatmap columns={columns} months={months} fit={{ columns: 3, gap: 3 }} accessibilityLabel="Last 12 weeks" />
      </ThemeInkProvider>,
    );
    layout("heatmap", 300);
    const ramp = scheme === "dark" ? [PAGE_DARK_INK.line, HEAT_RAMP[1], HEAT_RAMP[2], PAGE_DARK_INK.ok] : HEAT_RAMP;
    expect(svgAll("heat-0")[0].props.fill).toBe(ramp[0]);
    expect(svgAll("heat-2")[0].props.fill).toBe(HEAT_RAMP[2]);
    expect(svgAll("heat-3")[0].props.fill).toBe(ramp[3]);
    act(() => setAppearance("system"));
  });

  it("keeps the cell size and shows the latest weeks that fit, shifting the months", () => {
    render(<Heatmap columns={columns} months={months} fit={{ cell: 11, gap: 2 }} accessibilityLabel="h" />);
    layout("heatmap", 24); // two columns fit
    expect(screen.UNSAFE_getAllByType(Rect)).toHaveLength(10);
    const m = svgAll("heatmap-month");
    expect(m).toHaveLength(1);
    expect(m[0].props.x).toBe(13);
    expect(heatLayout(24, 3, { cell: 11, gap: 2 })).toEqual({ count: 2, cell: 11 });
  });

  it("is Nothing yet with no activity", () => {
    render(
      <Heatmap
        columns={[[0, 0, -1]]}
        months={[]}
        fit={{ cell: 11, gap: 2 }}
        accessibilityLabel="h"
        emptyText="No workouts"
      />,
    );
    expect(screen.getByText("No workouts")).toBeOnTheScreen();
  });
});

describe("CategoryBars", () => {
  it("draws each label, amount and a bar by ratio, with no share in words", () => {
    render(
      <CategoryBars
        items={[
          { label: "A", amount: "512", ratio: 1 },
          { label: "B", amount: "304", ratio: 0.59 },
        ]}
      />,
    );
    expect(screen.getByLabelText("B, 304")).toBeOnTheScreen();
    expect(screen.queryByText(/%$/)).toBeNull();
    const fills = screen.getAllByTestId("progress-fill", { includeHiddenElements: true });
    expect(flat(fills[1].props.style).width).toBe("59%");
  });
  it("is Nothing yet when empty", () => {
    render(<CategoryBars items={[]} emptyText="Nothing this month" />);
    expect(screen.getByText("Nothing this month")).toBeOnTheScreen();
  });
});

describe("EntryRow", () => {
  it("reads title, meta and trailing as one, with a divider and a recent arrow", () => {
    render(<EntryRow title="Row" meta="One · Two" trailing="9.50" trailingIcon="trendUp" divider size="page" />);
    expect(screen.getByLabelText("Row, One · Two, 9.50, recent")).toBeOnTheScreen();
    expect(screen.getByTestId("entry-trend-up", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId("row-divider", { includeHiddenElements: true })).toBeTruthy();
    expect(flat(screen.getByTestId("entry-row").props.style).minHeight).toBe(WIDGET.row.page);
  });
  it("draws a badge", () => {
    render(<EntryRow title="Row" badge={{ label: "Today", tone: "warn" }} size="band" />);
    expect(screen.getByText("Today")).toBeOnTheScreen();
  });
});

describe("TaskRow", () => {
  it("is a checkbox that toggles, with a red late label", async () => {
    const onToggle = jest.fn();
    render(
      <TaskRow
        title="Pay"
        due={{ label: "Yesterday", tone: "bad" }}
        dueStyle="text"
        done={false}
        onToggle={onToggle}
        size="card"
      />,
    );
    const box = screen.getByRole("checkbox", { name: "Pay" });
    expect(box.props.accessibilityState).toMatchObject({ checked: false });
    // Its ring closes at once under the Reanimated mock.
    await act(async () => activate(box));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(flat(screen.getByTestId("task-due").props.style).color).toBe(COLORS.bad);
  });
  it("draws the due label as a badge on the band, and a done tick", () => {
    render(<TaskRow title="Pay" due={{ label: "1d ago", tone: "bad" }} dueStyle="badge" done size="band" />);
    expect(screen.getByText("1d ago")).toBeOnTheScreen();
    expect(screen.getByTestId("task-check-on", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Pay" }).props.accessibilityState).toMatchObject({ checked: true });
  });

  /** Holds the ring's timing: it closes only when the test calls the returned function. */
  function holdRing() {
    const R = jest.requireMock<typeof import("react-native-reanimated")>("react-native-reanimated");
    const ends: ((finished: boolean) => void)[] = [];
    const spy = jest.spyOn(R, "withTiming").mockImplementation(((
      to: number,
      _c: unknown,
      done?: (f: boolean) => void,
    ) => {
      if (done) ends.push(done);
      return to;
    }) as typeof R.withTiming);
    return {
      close: () =>
        act(async () => {
          ends.splice(0).forEach((end) => end(true));
        }),
      restore: () => spy.mockRestore(),
    };
  }

  it("confirms a tick with a timed ring: the title reads done at once, the change is made when the ring closes", async () => {
    const ring = holdRing();
    const onToggle = jest.fn();
    render(
      <TaskRow
        title="Pay"
        dueStyle="text"
        done={false}
        onToggle={onToggle}
        toggle={{ pendingLabel: "Marking Done, tap to cancel" }}
        size="card"
      />,
    );
    await act(async () => activate(screen.getByRole("checkbox", { name: "Pay" })));
    // Running: the ring is drawn, the title struck through, the check still open, nothing saved.
    expect(screen.getByTestId("task-ring")).toBeTruthy();
    expect(flat(screen.getByText("Pay").props.style).textDecorationLine).toBe("line-through");
    expect(screen.getByTestId("task-check-off")).toBeTruthy();
    expect(onToggle).not.toHaveBeenCalled();
    const box = screen.getByRole("checkbox", { name: "Marking Done, tap to cancel" });
    expect(box.props.accessibilityState).toMatchObject({ busy: true });
    await ring.close();
    // Closed: the check fills and the change is made, once.
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("task-check-on")).toBeTruthy();
    expect(screen.queryByTestId("task-ring")).toBeNull();
    ring.restore();
  });

  it("takes a tick back with a second tap while the ring runs: nothing is saved", async () => {
    const ring = holdRing();
    const onToggle = jest.fn();
    render(<TaskRow title="Pay" dueStyle="text" done={false} onToggle={onToggle} size="card" />);
    await act(async () => activate(screen.getByRole("checkbox", { name: "Pay" })));
    await act(async () => activate(screen.getByRole("checkbox", { name: "Pay, tap to cancel" })));
    expect(screen.queryByTestId("task-ring")).toBeNull();
    expect(flat(screen.getByText("Pay").props.style).textDecorationLine).toBeUndefined();
    // The cancelled ring closing late confirms nothing.
    await ring.close();
    expect(onToggle).not.toHaveBeenCalled();
    expect(screen.getByTestId("task-check-off")).toBeTruthy();
    ring.restore();
  });

  it("opens a done row again at once, and shows a confirmed tick open again when the row reads open after it (a refused save)", async () => {
    const onToggle = jest.fn();
    const { rerender } = render(<TaskRow title="Pay" dueStyle="text" done onToggle={onToggle} size="card" />);
    await act(async () => activate(screen.getByRole("checkbox", { name: "Pay" })));
    expect(onToggle).toHaveBeenCalledTimes(1);
    // Reopened (done false), ticked again: the ring closes at once under the mock and the row reads done...
    rerender(<TaskRow title="Pay" dueStyle="text" done={false} onToggle={onToggle} size="card" />);
    await act(async () => activate(screen.getByRole("checkbox", { name: "Pay" })));
    expect(onToggle).toHaveBeenCalledTimes(2);
    rerender(<TaskRow title="Pay" dueStyle="text" done onToggle={onToggle} size="card" />);
    // ...then the save is refused: open again, and tickable.
    rerender(<TaskRow title="Pay" dueStyle="text" done={false} onToggle={onToggle} size="card" />);
    expect(screen.getByTestId("task-check-off")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Pay" }).props.accessibilityState).toMatchObject({ checked: false });
  });
});

describe("SectionHeader", () => {
  it("draws the count in red for bad news", () => {
    render(<SectionHeader label="Overdue" count={1} countTone="bad" />);
    expect(screen.getByRole("header")).toHaveTextContent("Overdue (1)");
    expect(flat(screen.getByText(" (1)").props.style).color).toBe(COLORS.bad);
  });
});

describe("Segmented", () => {
  it("exposes tabs with the selected one marked, and changes on press", () => {
    const onChange = jest.fn();
    const options = [
      { value: "a", label: "A" },
      { value: "b", label: "B" },
    ];
    render(<Segmented options={options} value="a" onChange={onChange} />);
    expect(screen.getByTestId("segmented").props.accessibilityRole).toBe("tablist");
    expect(screen.getByRole("tab", { name: "A" }).props.accessibilityState).toMatchObject({ selected: true });
    activate(screen.getByRole("tab", { name: "B" }));
    expect(onChange).toHaveBeenCalledWith("b");
    activate(screen.getByRole("tab", { name: "A" }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  // Board v103, round 79: every switch's chosen segment is one look.
  const options = [
    { value: "a", label: "A" },
    { value: "b", label: "B" },
  ];
  const kinds = [
    ["plain", {}],
    ["large", { large: true }],
    ["page", { large: true, page: true }],
    ["compact", { compact: true }],
  ] as const;

  it.each(kinds)("lifts the chosen segment of a %s switch on one soft shadow with no ring in light", (_, kind) => {
    render(<Segmented options={options} value="a" onChange={jest.fn()} {...kind} />);
    expect(flat(screen.getByTestId("segment-a").props.style)).toMatchObject({
      backgroundColor: COLORS.bg,
      boxShadow: "0 1px 2px rgba(17, 17, 26, 0.08)",
      borderWidth: 0,
    });
    expect(flat(screen.getByTestId("segment-b").props.style).boxShadow).toBeUndefined();
  });

  it.each(kinds)("keeps a 1 pt ring on the raised grey, with no shadow, for a %s switch in dark", (_, kind) => {
    act(() => setAppearance("dark"));
    render(
      <ThemeInkProvider>
        <Segmented options={options} value="a" onChange={jest.fn()} {...kind} />
      </ThemeInkProvider>,
    );
    expect(flat(screen.getByTestId("segment-a").props.style)).toMatchObject({
      backgroundColor: SWITCH_ON.dark.fill,
      borderWidth: 1,
      borderColor: SWITCH_ON.dark.ring,
    });
    expect(flat(screen.getByTestId("segment-a").props.style).boxShadow).toBeUndefined();
    expect(SWITCH_ON.dark).toMatchObject({ fill: "#2c2c30", ring: "#2c2c31" });
    act(() => setAppearance("system"));
  });
});

describe("rows on a list parted above each row (Home's band)", () => {
  it("EntryRow draws a lead, a red meta line and its own button outside the spoken words", () => {
    const onPress = jest.fn();
    render(
      <EntryRow
        title="“nasi lemak”"
        meta="Couldn't save"
        metaTone="bad"
        lead={<Text testID="lead">o</Text>}
        accessory={
          <Text testID="dismiss" onPress={onPress} accessibilityRole="button">
            x
          </Text>
        }
        size="band"
        topLine
        accessibilityLabel="nasi lemak, Couldn't save"
        bodyTestID="row-body"
      />,
    );
    expect(screen.getByTestId("row-body").props.accessibilityLabel).toBe("nasi lemak, Couldn't save");
    expect(screen.getByTestId("lead")).toBeOnTheScreen();
    fireEvent.press(screen.getByTestId("dismiss"));
    expect(onPress).toHaveBeenCalled();
    expect(screen.getByText("Couldn't save")).not.toHaveStyle({ color: COLORS.ink3 });
    expect(screen.getByTestId("entry-row")).toHaveStyle({ minHeight: WIDGET.row.band });
  });

  it("TaskRow takes a top line and an accessory", () => {
    render(
      <TaskRow
        title="Renew road tax"
        due={{ label: "1d ago", tone: "bad" }}
        dueStyle="badge"
        done={false}
        size="band"
        topLine
        accessory={<Text testID="remove">x</Text>}
      />,
    );
    expect(screen.getByTestId("remove")).toBeOnTheScreen();
    expect(screen.getByTestId("task-due")).toHaveTextContent("1d ago");
  });
});
