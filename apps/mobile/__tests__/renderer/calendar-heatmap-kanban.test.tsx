// The P1 grid views (T32): calendar, heatmap and kanban, drawn from the shared sample data (preview-data.ts, the same
// loaders a web template preview runs) and from hand-made fixtures. Every shaded cell is checked against the shared
// heat scale the web uses (calendarThresholds / heatThresholds, heatLevel) through the native heatShade, so a day gets
// the shade it gets on the web; the board's columns snap one column per swipe.
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import { StyleSheet } from "react-native";

import { addLocalDays, formatValue, shortValue } from "@storelah/shared/format";
import type { CalendarDay, RowGroup, WeekdayHourBucket } from "@storelah/shared/records/component-data";
import type { ComponentType, ConfigOf } from "@storelah/shared/registry/components";
import { calendarMonth, calendarThresholds } from "@storelah/shared/render/calendar";
import { heatLevel, heatThresholds } from "@storelah/shared/render/heat-scale";
import { heatDayName, heatmapFormat, hourGrid, yearGrid } from "@storelah/shared/render/heatmap";
import { kanbanDate } from "@storelah/shared/render/kanban";
import {
  previewCalendar,
  previewHeatmap,
  previewKanban,
  previewTables,
  type PreviewTable,
} from "@storelah/shared/templates/preview-data";
import { sampleRecords } from "@storelah/shared/templates/sample";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { resolveThemeTokens } from "@storelah/shared/theme/palettes";

import { VIEWS, type Collection, type RenderCtx } from "@/renderer/views";
import { calendarDayLabel } from "@/renderer/views/calendar";
import { HOURLY_MIN, cellAt } from "@/renderer/views/heatmap";
import { KANBAN_GAP, kanbanColumnWidth } from "@/renderer/views/kanban";
import { setAppearance } from "@/ui/appearance";
import {
  COLORS,
  ON_COLOR_RAISED,
  THEME as SCHEMES,
  ThemeInkProvider,
  cardLook,
  heatShade,
  onColorInk,
} from "@/ui/tokens";

// The views' index reaches the API client (the form and table views); the session cookie is stubbed.
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const TODAY = "2026-10-16";
const FILL = "#2563eb";
const THEME = resolveThemeTokens(null);
const PALETTE = { data: THEME.data, dataInk: THEME.dataInk, surface: COLORS.surface, ink2: COLORS.ink2 };
const ON = onColorInk(FILL, THEME);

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
        { key: "status", label: "Status", type: "select", options: select("due", "late", "paid") },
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
const field = (t: PreviewTable, key: string) => t.col.fields.find((f) => f.key === key)!;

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

function draw<K extends ComponentType>(type: K, data: unknown, ctx: RenderCtx<ConfigOf<K>>) {
  const { Render } = VIEWS[type] as unknown as { Render: (p: { data: unknown; ctx: unknown }) => React.ReactNode };
  return render(<Render data={data} ctx={ctx} />);
}

const bgOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).backgroundColor;
/** The plain card's look of a level (web heatStyle), or the empty cell's surface. */
const shadeBg = (level: number, count: number, fill?: string) =>
  level ? heatShade(level, count, PALETTE, fill).bg : fill ? ON.ink.surface : COLORS.surface;

const layout = (testID: string, width: number) =>
  fireEvent(screen.getByTestId(testID), "layout", { nativeEvent: { layout: { x: 0, y: 0, width, height: 300 } } });

const tapAt = (gestureId: string, x: number, y: number) =>
  act(() =>
    fireGestureHandler(getByGestureTestId(gestureId), [
      { state: State.BEGAN, x, y },
      { state: State.ACTIVE, x, y },
      { state: State.END, x, y },
    ]),
  );

// ---- calendar --------------------------------------------------------------------------------------------------------

describe("calendar", () => {
  const { month, cells } = calendarMonth(TODAY);
  const day = (n: number) => `2026-10-${String(n).padStart(2, "0")}`;

  it("as an agenda draws the month Monday first, each day's newest titles and how many more", () => {
    const config: ConfigOf<"calendar"> = { collection: "bills", dateField: "due", titleField: "payee" };
    const days: CalendarDay[] = [
      { day: day(3), count: 5, value: 5, titles: ["Rent", "Water"] },
      { day: TODAY, count: 1, value: 1, titles: [null] },
    ];
    draw("calendar", days, ctxFor(bills, config));
    expect(screen.getByText(month)).toBeOnTheScreen();
    // October 2026 starts on a Thursday: three blanks, then 31 days.
    expect(cells.filter((c) => c === null)).toHaveLength(3);
    for (let n = 1; n <= 31; n++) expect(screen.getByTestId(`calendar-day-${day(n)}`)).toBeOnTheScreen();
    const busy = within(screen.getByTestId(`calendar-day-${day(3)}`));
    expect(busy.getByText("Rent")).toBeOnTheScreen();
    expect(busy.getByText("Water")).toBeOnTheScreen();
    expect(busy.getByText("+3")).toBeOnTheScreen();
    expect(bgOf(`calendar-day-${day(3)}`)).toBe(COLORS.surface);
    expect(bgOf(`calendar-day-${day(4)}`)).toBe(COLORS.bg);
    // An entry without a title reads "entry", as on the web; today is circled.
    expect(within(screen.getByTestId(`calendar-day-${TODAY}`)).getByText("entry")).toBeOnTheScreen();
    expect(within(screen.getByTestId(`calendar-day-${TODAY}`)).getByTestId("calendar-today")).toBeOnTheScreen();
    expect(screen.getByLabelText(`Today, 16 ${month}: 1 entry, entry`)).toBeOnTheScreen();
    expect(screen.queryByTestId("heat-legend")).toBeNull();
  });

  it("tapping a day spells it out under the grid, and tapping it again clears it", () => {
    const config: ConfigOf<"calendar"> = { collection: "bills", dateField: "due", titleField: "payee" };
    const days: CalendarDay[] = [{ day: day(3), count: 5, value: 5, titles: ["Rent", "Water"] }];
    draw("calendar", days, ctxFor(bills, config));
    fireEvent.press(screen.getByTestId(`calendar-day-${day(3)}`));
    const said = calendarDayLabel(`3 ${month}`, days[0], {
      heat: false,
      sum: false,
      titleField: field(bills, "payee"),
    });
    expect(said).toBe(`3 ${month}: 5 entries, Rent, Water, and 3 more`);
    expect(screen.getByTestId("calendar-readout")).toHaveTextContent(said);
    expect(screen.getByTestId(`calendar-day-${day(3)}`)).toBeSelected();
    fireEvent.press(screen.getByTestId(`calendar-day-${day(3)}`));
    expect(screen.queryByTestId("calendar-readout")).toBeNull();
  });

  it("as a heatmap shades every sample day by the shared heatLevel and labels the legend with the steps", () => {
    const config: ConfigOf<"calendar"> = {
      collection: "water",
      dateField: "day",
      titleField: "ml",
      style: "heatmap",
      heat: { aggregate: "sum", field: "ml" },
    };
    const days = previewCalendar(water, config, TODAY);
    expect(days.length).toBeGreaterThan(0);
    draw("calendar", days, ctxFor(water, config));
    const steps = calendarThresholds(undefined, Math.max(0, ...days.map((d) => d.value)), false);
    const byDay = new Map(days.map((d) => [d.day, d]));
    for (let n = 1; n <= 31; n++) {
      const entry = byDay.get(day(n));
      expect(bgOf(`calendar-day-${day(n)}`)).toBe(shadeBg(entry ? heatLevel(entry.value, steps) : 0, steps.length));
    }
    const legend = within(screen.getByTestId("heat-legend"));
    const ml = field(water, "ml");
    for (const t of steps)
      expect(legend.getByText(`${shortValue(Math.round(t * 100) / 100, ml).short}+`)).toBeOnTheScreen();
  });

  it("counts whole entries, and draws today inverted on a strong shade", () => {
    const config: ConfigOf<"calendar"> = {
      collection: "water",
      dateField: "day",
      titleField: "ml",
      style: "heatmap",
      heat: { aggregate: "count" },
    };
    const days: CalendarDay[] = [
      { day: day(1), count: 1, value: 1, titles: [] },
      { day: day(2), count: 3, value: 3, titles: [] },
      { day: TODAY, count: 8, value: 8, titles: [] },
    ];
    draw("calendar", days, ctxFor(water, config));
    const steps = calendarThresholds(undefined, 8, true);
    expect(steps).toEqual([1, 2, 4, 6]);
    expect(bgOf(`calendar-day-${day(1)}`)).toBe(shadeBg(1, 4));
    expect(bgOf(`calendar-day-${day(2)}`)).toBe(shadeBg(heatLevel(3, steps), 4));
    expect(bgOf(`calendar-day-${TODAY}`)).toBe(shadeBg(4, 4));
    expect(bgOf(`calendar-day-${day(5)}`)).toBe(COLORS.surface);
    expect(bgOf("calendar-today")).toBe(COLORS.bg);
    expect(screen.getByLabelText(`Today, 16 ${month}: 8 entries`)).toBeOnTheScreen();
    expect(within(screen.getByTestId("heat-legend")).getByText("6+")).toBeOnTheScreen();
  });

  it("on a colour card the shades are white, and empty days take the card's tinted surface", () => {
    const config: ConfigOf<"calendar"> = {
      collection: "water",
      dateField: "day",
      titleField: "ml",
      style: "heatmap",
      heat: { aggregate: "count", thresholds: [1, 4] },
      card: "color",
    };
    const days: CalendarDay[] = [
      { day: day(1), count: 1, value: 1, titles: [] },
      { day: day(2), count: 5, value: 5, titles: [] },
    ];
    draw("calendar", days, ctxFor(water, config, { colors: [FILL] }));
    expect(bgOf(`calendar-day-${day(1)}`)).toBe(shadeBg(1, 2, FILL));
    expect(bgOf(`calendar-day-${day(2)}`)).toBe(shadeBg(2, 2, FILL));
    expect(bgOf(`calendar-day-${day(3)}`)).toBe(ON.ink.surface);
  });
});

// ---- heatmap ---------------------------------------------------------------------------------------------------------

describe("heatmap", () => {
  it("year: shades the sample days by the shared quartile steps, captions the total and opens on today", () => {
    const config: ConfigOf<"heatmap"> = {
      collection: "water",
      layout: "year",
      dateField: "day",
      aggregate: "sum",
      field: "ml",
    };
    const data = previewHeatmap(water, config, TODAY);
    expect(data.days.length).toBeGreaterThan(0);
    draw("heatmap", data, ctxFor(water, config));
    const { first } = yearGrid(TODAY);
    const shown = data.days.filter((d) => d.day >= first && d.day <= TODAY);
    const steps = heatThresholds(
      undefined,
      shown.map((d) => d.value),
      false,
    );
    for (const d of shown) expect(bgOf(`heat-${d.day}`)).toBe(shadeBg(heatLevel(d.value, steps), steps.length));
    const quiet = addLocalDays(TODAY, -200);
    expect(bgOf(`heat-${quiet}`)).toBe(COLORS.surface);
    // Days before the first shown are blanks, with no cell.
    expect(screen.queryByTestId(`heat-${addLocalDays(first, -1)}`)).toBeNull();
    const fmt = heatmapFormat(config, field(water, "ml"));
    const total = shown.reduce((s, d) => s + d.value, 0);
    expect(screen.getByText(`${fmt.short(total)} on ${shown.length} active days`)).toBeOnTheScreen();
    expect(screen.getByText("Last 12 months")).toBeOnTheScreen();
    expect(screen.getByTestId("heatmap-year").props.accessibilityLabel).toMatch(/^Last 12 months: .+ Busiest /);
  });

  it("year: a tap finds the day under the finger, rings it and reads it out", () => {
    const config: ConfigOf<"heatmap"> = { collection: "water", layout: "year", dateField: "day", aggregate: "count" };
    const days = [
      { day: TODAY, count: 3, value: 3 },
      { day: addLocalDays(TODAY, -1), count: 1, value: 1 },
    ];
    draw("heatmap", { days, cells: [] }, ctxFor(water, config));
    const { start } = yearGrid(TODAY);
    const index = Math.round((Date.parse(TODAY) - Date.parse(start)) / 86_400_000);
    const pitch = 11 + 3; // before layout: the smallest cell and the gap
    tapAt("heatmap-year-tap", Math.floor(index / 7) * pitch + 5, (index % 7) * pitch + 5);
    expect(screen.getByTestId("heat-readout")).toHaveTextContent(`${heatDayName(TODAY)}: 3 entries`);
    expect(screen.getByTestId("heat-selected")).toBeOnTheScreen();
    tapAt("heatmap-year-tap", Math.floor(index / 7) * pitch + 5, (index % 7) * pitch + 5);
    expect(screen.queryByTestId("heat-readout")).toBeNull();
  });

  it("says so when there is nothing to shade", () => {
    const config: ConfigOf<"heatmap"> = { collection: "water", layout: "year", dateField: "day", aggregate: "count" };
    const { unmount } = draw("heatmap", { days: [], cells: [] }, ctxFor(water, config));
    expect(screen.getByText("Nothing in the last year yet.")).toBeOnTheScreen();
    unmount();
    draw("heatmap", { days: [], cells: [] }, ctxFor(water, { ...config, layout: "weekday_hour" }));
    expect(screen.getByText("Nothing recorded yet.")).toBeOnTheScreen();
  });

  describe("weekday x hour", () => {
    const config: ConfigOf<"heatmap"> = {
      collection: "water",
      layout: "weekday_hour",
      dateField: "day",
      aggregate: "count",
    };
    const cells: WeekdayHourBucket[] = [
      { weekday: 1, hour: 9, count: 2, value: 2 },
      { weekday: 1, hour: 10, count: 1, value: 1 },
      { weekday: 5, hour: 20, count: 6, value: 6 },
      { weekday: 7, hour: 23, count: 1, value: 1 },
    ];

    it("bins the hours in threes on a phone, each bin on its own scale", () => {
      draw("heatmap", { days: [], cells }, ctxFor(water, config));
      layout("heatmap-hours", 343);
      expect(screen.getByTestId("heatmap-hours-3")).toBeOnTheScreen();
      const grid = hourGrid(cells, 3);
      const steps = heatThresholds(undefined, grid.flat(), true);
      for (let d = 0; d < 7; d++)
        for (let i = 0; i < 8; i++)
          expect(bgOf(`heat-${d}-${i}`)).toBe(shadeBg(heatLevel(grid[d][i], steps), steps.length));
      expect(grid[0][3]).toBe(3);
      // The axes are drawn for the eye only; VoiceOver reads the grid's summary.
      const hidden = { includeHiddenElements: true };
      expect(screen.getByText("Mon", hidden)).toBeOnTheScreen();
      expect(screen.getByText("9a", hidden)).toBeOnTheScreen();
      expect(screen.queryByText("Mon")).toBeNull();
      expect(screen.getByTestId("heatmap-hours-3").props.accessibilityLabel).toBe(
        "By weekday and hour. Busiest Fri 6–9 pm: 6 entries.",
      );
    });

    it("shows all 24 hours from a tablet width, and scales given thresholds by the bin", () => {
      const given = { ...config, thresholds: [1, 5] };
      draw("heatmap", { days: [], cells }, ctxFor(water, given));
      layout("heatmap-hours", HOURLY_MIN);
      expect(screen.getByTestId("heatmap-hours-1")).toBeOnTheScreen();
      expect(bgOf("heat-0-9")).toBe(shadeBg(1, 2));
      expect(bgOf("heat-4-20")).toBe(shadeBg(2, 2));
      layout("heatmap-hours", 343);
      // Three-hour bins: the steps are 3 and 15, so Monday 9-12 (3) is the first shade and Friday 6-9 pm (6) too.
      expect(bgOf("heat-0-3")).toBe(shadeBg(1, 2));
      expect(bgOf("heat-4-6")).toBe(shadeBg(1, 2));
    });

    it("a tap reads out the bin under the finger", () => {
      draw("heatmap", { days: [], cells }, ctxFor(water, config));
      layout("heatmap-hours", 343);
      const cell = (343 - 32 - 7 * 4) / 8;
      const pitch = cell + 4;
      tapAt("heatmap-hours-tap", 6 * pitch + 2, 4 * pitch + 2);
      expect(screen.getByTestId("heat-readout")).toHaveTextContent("Fri 6–9 pm: 6 entries");
    });
  });

  it("cellAt maps a point to its cell and ignores the edges", () => {
    expect(cellAt(0, 0, 14, 53, 7)).toEqual({ col: 0, row: 0 });
    expect(cellAt(14 * 52 + 3, 14 * 6 + 3, 14, 53, 7)).toEqual({ col: 52, row: 6 });
    expect(cellAt(14 * 53, 0, 14, 53, 7)).toBeNull();
    expect(cellAt(-1, 0, 14, 53, 7)).toBeNull();
    expect(cellAt(0, 0, 0, 53, 7)).toBeNull();
  });
});

// ---- kanban ----------------------------------------------------------------------------------------------------------

describe("kanban", () => {
  const config: ConfigOf<"kanban"> = {
    collection: "bills",
    groupField: "status",
    titleField: "payee",
    subtitleField: "payee",
    amountField: "amount",
    dateField: "due",
    sumField: "amount",
  };

  it("draws a column per choice in choice order, with counts, sums and the sample cards", () => {
    const data = previewKanban(bills, config);
    draw("kanban", data, ctxFor(bills, config));
    const total = data.groups.reduce((n, g) => n + g.count, 0);
    expect(screen.getByText(`${total} ${total === 1 ? "entry" : "entries"}`)).toBeOnTheScreen();
    const ids = screen.getAllByTestId(/^kanban-column-/).map((c) => c.props.testID as string);
    expect(ids).toEqual(data.groups.map((g) => `kanban-column-${g.value ?? "none"}`));
    expect(ids.slice(0, 3)).toEqual(["kanban-column-due", "kanban-column-late", "kanban-column-paid"]);
    for (const g of data.groups) {
      const column = within(screen.getByTestId(`kanban-column-${g.value ?? "none"}`));
      expect(column.getByText(g.label)).toBeOnTheScreen();
      expect(column.getByText(String(g.count))).toBeOnTheScreen();
      for (const r of g.rows) {
        const title = formatValue(r.data.payee, field(bills, "payee")) || "Untitled";
        expect(within(screen.getByTestId(`kanban-card-${r.id}`)).getAllByText(title).length).toBeGreaterThan(0);
      }
    }
  });

  it("dates, amounts, empty columns and the rest of a long column", () => {
    const groups: RowGroup[] = [
      {
        value: "due",
        label: "Due",
        count: 7,
        rows: [{ id: "r1", seq: 1, data: { payee: "Rent", amount: 1200, due: "2026-10-20" } }],
      },
      { value: "paid", label: "Paid", count: 0, rows: [] },
    ];
    draw("kanban", { groups, sums: { due: 1200 } }, ctxFor(bills, config));
    const due = within(screen.getByTestId("kanban-column-due"));
    expect(kanbanDate("2026-10-20", field(bills, "due"))).toBe("20 Oct");
    expect(due.getByText("Rent · 20 Oct")).toBeOnTheScreen();
    const amount = shortValue(1200, field(bills, "amount"));
    expect(due.getAllByText(amount.short)).toHaveLength(2); // the card's amount and the column's sum
    expect(due.getByText("+6 more")).toBeOnTheScreen();
    const paid = within(screen.getByTestId("kanban-column-paid"));
    expect(paid.getByText("Nothing here")).toBeOnTheScreen();
    expect(paid.getByText(shortValue(0, field(bills, "amount")).short)).toBeOnTheScreen();
    expect(screen.getByTestId("kanban-column-due").props.accessibilityLabel).toBe(`Due, 7 entries, ${amount.full}`);
    expect(screen.getByText("7 entries")).toBeOnTheScreen();
  });

  it("snaps one column per swipe, each landing flush with the card's padding", () => {
    draw("kanban", previewKanban(bills, config), ctxFor(bills, config));
    layout("kanban-board", 343);
    const scroll = screen.getByTestId("kanban-scroll");
    const column = kanbanColumnWidth(343);
    expect(column).toBe(Math.round(343 * 0.78));
    expect(scroll.props.snapToInterval).toBe(column + KANBAN_GAP);
    expect(scroll.props.snapToAlignment).toBe("start");
    expect(scroll.props.disableIntervalMomentum).toBe(true);
    expect(scroll.props.decelerationRate).toBe("fast");
    expect(StyleSheet.flatten(screen.getByTestId("kanban-column-due").props.style).width).toBe(column);
    // A tablet: fixed columns (web sm:w-64), and the snap follows them.
    layout("kanban-board", 768);
    expect(screen.getByTestId("kanban-scroll").props.snapToInterval).toBe(256 + KANBAN_GAP);
    expect(kanbanColumnWidth(400)).toBe(288); // web max-w-72
  });

  it("says so when the board has no columns", () => {
    draw("kanban", { groups: [] }, ctxFor(bills, config));
    expect(screen.getByText("Nothing here yet.")).toBeOnTheScreen();
    expect(screen.getByText("0 entries")).toBeOnTheScreen();
    expect(screen.queryByTestId("kanban-scroll")).toBeNull();
  });

  it("on a colour card the columns take the card's tinted surface and the cards a stronger white", () => {
    const groups: RowGroup[] = [
      { value: "due", label: "Due", count: 1, rows: [{ id: "r1", seq: 1, data: { payee: "Rent" } }] },
    ];
    draw("kanban", { groups }, ctxFor(bills, { ...config, card: "color" }, { colors: [FILL] }));
    expect(bgOf("kanban-column-due")).toBe(ON.ink.surface);
    expect(bgOf("kanban-card-r1")).toBe(ON_COLOR_RAISED);
  });

  it("on a plain card the cards are white on the grey column", () => {
    const groups: RowGroup[] = [
      { value: "due", label: "Due", count: 1, rows: [{ id: "r1", seq: 1, data: { payee: "Rent" } }] },
    ];
    draw("kanban", { groups }, ctxFor(bills, config));
    expect(bgOf("kanban-column-due")).toBe(COLORS.surface);
    expect(bgOf("kanban-card-r1")).toBe(COLORS.bg);
  });
});

describe("kanban in each scheme", () => {
  const config: ConfigOf<"kanban"> = {
    collection: "bills",
    groupField: "status",
    titleField: "payee",
    subtitleField: "payee",
    amountField: "amount",
    dateField: "due",
    sumField: "amount",
  };
  afterEach(() => act(() => setAppearance("system")));

  it.each(["light", "dark"] as const)(
    "sets its columns and cards apart inside the plain card on the %s page",
    (scheme) => {
      act(() => setAppearance(scheme));
      const t = SCHEMES[scheme];
      const data = previewKanban(bills, config);
      const { Render } = VIEWS.kanban as unknown as { Render: (p: { data: unknown; ctx: unknown }) => React.ReactNode };
      render(
        <ThemeInkProvider>
          <Render data={data} ctx={ctxFor(bills, config)} />
        </ThemeInkProvider>,
      );
      const card = cardLook(t.ink);
      const g = data.groups.find((x) => x.rows.length > 0)!;
      // The column is a step off the card's own fill, and a card in it is the card's fill again.
      expect(bgOf(`kanban-column-${g.value ?? "none"}`)).toBe(t.dark ? t.ink.surface2 : t.ink.surface);
      expect(bgOf(`kanban-column-${g.value ?? "none"}`)).not.toBe(card.fill);
      expect(bgOf(`kanban-card-${g.rows[0].id}`)).toBe(card.fill);
    },
  );
});
