// Designed views (T34): the custom card draws every block and repeat item kind of registry/custom.ts from the shared
// interpreter's results (render/custom.ts), a hero switches to its alert's colour and verdict, and a kind this build
// does not know turns the card into its Problem. Numbers and placeholders are checked against the same shared helpers
// the web renders with; the Overview path runs on the shared sample data (preview-data.ts previewCustom).
import { fireEvent, render, screen, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { Bar } from "victory-native";

import type { CustomResult } from "@storelah/shared/records/component-data";
import { VIEW_ICONS, type CustomConfig } from "@storelah/shared/registry/custom";
import { customCtx, fill, heroFill, shortOf, type CustomField } from "@storelah/shared/render/custom";
import { previewCustom, previewTables } from "@storelah/shared/templates/preview-data";
import { sampleRecords } from "@storelah/shared/templates/sample";
import type { TemplateSpec } from "@storelah/shared/templates/spec";
import { ON_COLOR_SERIES } from "@storelah/shared/theme/chart";

import { VIEW_ICON_SVGS } from "@/renderer/view-icons";
import { VIEWS, type Collection, type RenderCtx } from "@/renderer/views";
import { CustomCard, repeatColumns, tileColumns, unknownKind } from "@/renderer/views/custom";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const TODAY = "2026-10-16";
const select = (...values: string[]) => ({
  choices: values.map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })),
});

const FIELDS = [
  { key: "due", label: "Due", type: "date", options: {} },
  { key: "payee", label: "Payee", type: "text", options: {} },
  { key: "amount", label: "Amount", type: "currency", options: { currency: "MYR" } },
  { key: "status", label: "Status", type: "select", options: select("due", "late", "paid") },
] as unknown as CustomField[];

const DATA: Record<string, CustomResult> = {
  spent: { kind: "value", value: 1250 },
  budget: { kind: "value", value: 1000 },
  count: { kind: "value", value: 3 },
  by_status: {
    kind: "series",
    points: [
      { label: "paid", value: 900 },
      { label: "due", value: 350 },
    ],
  },
  recent: {
    kind: "rows",
    rows: [
      { payee: "Rent", amount: 900, status: "paid" },
      { payee: "Water", amount: 50, status: "late" },
      { payee: "Phone", amount: 300, status: "due" },
    ],
  },
};

const QUERIES: CustomConfig["queries"] = [
  { name: "spent", kind: "value", aggregate: "sum", field: "amount" },
  { name: "budget", kind: "value", aggregate: "max", field: "amount" },
  { name: "count", kind: "value", aggregate: "count" },
  {
    name: "by_status",
    kind: "series",
    aggregate: "sum",
    field: "amount",
    groupBy: { field: "status", bucket: "value" },
  },
  { name: "recent", kind: "rows", limit: 3 },
];

const cfg = (blocks: CustomConfig["blocks"], over: Partial<CustomConfig> = {}): CustomConfig => ({
  collection: "bills",
  wide: false,
  queries: QUERIES,
  blocks,
  ...over,
});

const ctx = customCtx(cfg([{ type: "divider" }]), DATA, FIELDS);
const money = (value: number) => shortOf({ value, field: FIELDS[2] }).short;

function draw(config: CustomConfig, colors?: string[]) {
  return render(<CustomCard title="Bills" config={config} fields={FIELDS} data={DATA} colors={colors} testID="card" />);
}

/** Decorative icons are hidden from assistive tech (and so from default queries). */
const HIDDEN = { includeHiddenElements: true };
const bgOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style).backgroundColor;

describe("view icons", () => {
  it("has a Hugeicon for every icon a view may name, and nothing else", () => {
    expect(Object.keys(VIEW_ICON_SVGS).sort()).toEqual([...VIEW_ICONS].sort());
    for (const name of VIEW_ICONS) expect(Array.isArray(VIEW_ICON_SVGS[name])).toBe(true);
  });
});

describe("custom card", () => {
  it("draws the headline blocks: hero, heading, text, stats side by side, divider and a badge that holds", () => {
    draw(
      cfg([
        {
          type: "hero",
          value: { query: "spent" },
          format: "currency",
          icon: "wallet",
          eyebrow: "This month",
          aside: "Steady",
          caption: "{count} bills so far",
        },
        { type: "heading", text: "Where it went" },
        { type: "text", text: "Spent {spent} of {budget}", muted: true },
        {
          type: "stat",
          label: "Count",
          value: { query: "count" },
          format: "number",
          icon: "receipt",
          sub: "this month",
        },
        {
          type: "stat",
          label: "Left",
          value: { op: "sub", a: { query: "budget" }, b: { query: "spent" } },
          format: "currency",
        },
        { type: "divider" },
        {
          type: "badge",
          text: "Over budget",
          tone: "bad",
          when: { value: { query: "spent" }, op: "gt", than: { query: "budget" } },
        },
        {
          type: "badge",
          text: "On track",
          tone: "ok",
          when: { value: { query: "spent" }, op: "lt", than: { query: "budget" } },
        },
        { type: "icon", icon: "piggy_bank", tone: "ok" },
      ]),
    );
    expect(screen.getByRole("header", { name: "Bills" })).toBeOnTheScreen();
    const hero = within(screen.getByTestId("custom-hero"));
    expect(hero.getByText("This month")).toBeOnTheScreen();
    expect(hero.getByText("Steady")).toBeOnTheScreen();
    expect(hero.getByText(shortOf({ value: 1250 }, "currency").short)).toBeOnTheScreen();
    expect(hero.getByText(fill(ctx, "{count} bills so far"))).toBeOnTheScreen();
    expect(hero.getByTestId("view-icon-wallet", HIDDEN)).toBeOnTheScreen();
    expect(screen.getByText("Where it went")).toBeOnTheScreen();
    expect(screen.getByText(fill(ctx, "Spent {spent} of {budget}"))).toBeOnTheScreen();
    // The two stats share a row of the grid; the second is arithmetic over two queries.
    const grid = within(screen.getByTestId("custom-grid"));
    expect(grid.getByText("this month")).toBeOnTheScreen();
    expect(grid.getByTestId("view-icon-receipt", HIDDEN)).toBeOnTheScreen();
    expect(grid.getByText(shortOf({ value: -250 }, "currency").short)).toBeOnTheScreen();
    expect(screen.getByTestId("custom-divider")).toBeOnTheScreen();
    expect(screen.getByText("Over budget")).toBeOnTheScreen();
    expect(screen.queryByText("On track")).toBeNull();
    expect(screen.getByTestId("view-icon-piggy_bank", HIDDEN)).toBeOnTheScreen();
  });

  it("draws progress as a bar and a ring, red past the target, and reads both in full", () => {
    draw(
      cfg([
        {
          type: "progress",
          label: "Budget",
          value: { query: "spent" },
          max: { query: "budget" },
          style: "bar",
          format: "currency",
        },
        { type: "progress", label: "Paid", value: { number: 3 }, max: { number: 4 }, style: "ring", format: "percent" },
      ]),
    );
    const bar = screen.getByTestId("custom-bar");
    expect(bar.props.accessibilityLabel).toBe(
      `Budget, ${shortOf({ value: 1250 }, "currency").full} of ${shortOf({ value: 1000 }, "currency").full}, over the target`,
    );
    expect(screen.getByTestId("custom-ring").props.accessibilityLabel).toBe("Paid, 75%");
    // As on the web: the share in the ring, and (format "percent") as the amount beside it.
    expect(within(screen.getByTestId("custom-ring")).getAllByText("75%")).toHaveLength(2);
  });

  it("ranks a series as bars and plots a chart block from its query", () => {
    draw(
      cfg([
        { type: "bars", title: "By status", series: "by_status", format: "auto" },
        { type: "chart", title: "Trend", kind: "bar", series: "by_status" },
      ]),
    );
    const bars = within(screen.getByTestId("custom-bars"));
    expect(bars.getByText("By status")).toBeOnTheScreen();
    expect(bars.getByLabelText(`paid, ${shortOf({ value: 900, field: FIELDS[2] }).full}`)).toBeOnTheScreen();
    expect(bars.getByText(money(350))).toBeOnTheScreen();
    const chart = within(screen.getByTestId("custom-chart"));
    expect(chart.getByText("Trend")).toBeOnTheScreen();
    expect(chart.getByTestId("chart-body")).toBeOnTheScreen();
    const props = (Bar as unknown as jest.Mock).mock.calls.at(-1)![0];
    expect(props.points.map((p: { yValue: number }) => p.yValue)).toEqual([900, 350]);
  });

  it("repeats its items per row as a grid, every item kind filled from the row", () => {
    draw(
      cfg([
        {
          type: "repeat",
          rows: "recent",
          columns: 2,
          items: [
            {
              type: "icon",
              icon: "receipt",
              cases: [
                { field: "status", equals: "paid", icon: "check", tone: "ok" },
                { field: "status", equals: "late", icon: "alert", tone: "bad" },
              ],
            },
            { type: "heading", text: "{payee}" },
            { type: "stat", label: "Amount", value: { field: "amount" } },
            { type: "progress", label: "Of rent", value: { field: "amount" }, max: { number: 900 }, style: "bar" },
            {
              type: "badge",
              text: "Late",
              tone: "bad",
              when: { value: { field: "amount" }, op: "lt", than: { number: 100 } },
            },
            { type: "text", text: "Status {status}" },
          ],
        },
      ]),
    );
    const rent = within(screen.getByTestId("custom-row-0"));
    expect(rent.getByText("Rent")).toBeOnTheScreen();
    expect(rent.getByLabelText("check")).toBeOnTheScreen();
    expect(rent.getByText(money(900))).toBeOnTheScreen();
    expect(rent.getByText(fill(ctx, "Status {status}", { status: "paid" }))).toBeOnTheScreen();
    expect(rent.queryByText("Late")).toBeNull();
    const water = within(screen.getByTestId("custom-row-1"));
    expect(water.getByLabelText("alert")).toBeOnTheScreen();
    expect(water.getByText("Late")).toBeOnTheScreen();
    // No case matches "due": the default icon.
    expect(within(screen.getByTestId("custom-row-2")).getByLabelText("receipt")).toBeOnTheScreen();
  });

  it("lays a strip out as small tiles that scroll sideways, and says when a repeat has no rows", () => {
    draw(
      cfg([
        {
          type: "repeat",
          rows: "recent",
          columns: 4,
          layout: "strip",
          items: [
            { type: "text", text: "{payee}" },
            { type: "stat", label: "Amount", value: { field: "amount" } },
            { type: "icon", icon: "money" },
            {
              type: "badge",
              text: "Paid",
              tone: "ok",
              when: { value: { field: "amount" }, op: "gte", than: { number: 900 } },
            },
            { type: "progress", label: "Of rent", value: { field: "amount" }, max: { number: 900 }, style: "ring" },
          ],
        },
        { type: "repeat", rows: "budget", columns: 1, items: [{ type: "heading", text: "x" }], empty: "No bills yet." },
      ]),
    );
    expect(screen.getByTestId("custom-strip").props.horizontal).toBe(true);
    const first = within(screen.getByTestId("custom-tile-0"));
    expect(first.getByText("Rent")).toBeOnTheScreen();
    expect(first.getByText("Paid")).toBeOnTheScreen();
    expect(first.getByTestId("custom-ring")).toBeOnTheScreen();
    expect(within(screen.getByTestId("custom-tile-1")).queryByText("Paid")).toBeNull();
    expect(screen.getByText("No bills yet.")).toBeOnTheScreen();
  });

  it("fills a hero view with its colour, switching to the alert's colour and verdict while it holds", () => {
    const hero = (when: "gt" | "lt") =>
      cfg(
        [
          { type: "hero", value: { query: "spent" }, aside: "Fine" },
          { type: "chart", title: "Trend", kind: "bar", series: "by_status" },
        ],
        {
          look: {
            style: "hero",
            color: "green",
            alert: {
              when: { value: { query: "spent" }, op: when, than: { query: "budget" } },
              color: "red",
              text: "Over",
            },
          },
        },
      );
    draw(hero("lt"));
    expect(bgOf("card")).toBe(heroFill("green"));
    expect(screen.getByText("Fine")).toBeOnTheScreen();
    // On colour the chart draws in the white series.
    expect((Bar as unknown as jest.Mock).mock.calls.at(-1)![0].color).toBe(ON_COLOR_SERIES[0]);
    screen.unmount();
    draw(hero("gt"));
    expect(bgOf("card")).toBe(heroFill("red"));
    expect(screen.getByText("Over")).toBeOnTheScreen();
    expect(screen.queryByText("Fine")).toBeNull();
  });

  it("turns a block or repeat item kind it does not know into the card's Problem", () => {
    const future = cfg([{ type: "heading", text: "Hi" }, { type: "sparkline", series: "by_status" } as never]);
    expect(unknownKind(future)).toBe("sparkline");
    draw(future);
    expect(screen.getByRole("alert")).toBeOnTheScreen();
    expect(screen.getByText(/Bills uses a block this version of the app cannot draw \(sparkline\)/)).toBeOnTheScreen();
    expect(screen.queryByText("Hi")).toBeNull();
    screen.unmount();
    const item = cfg([{ type: "repeat", rows: "recent", columns: 1, items: [{ type: "gauge" } as never] }]);
    expect(unknownKind(item)).toBe("gauge");
    draw(item);
    expect(screen.getByText(/cannot draw \(gauge\)/)).toBeOnTheScreen();
    expect(unknownKind(cfg([{ type: "divider" }]))).toBeNull();
    expect(unknownKind(cfg([{ type: "toString" } as never]))).toBe("toString");
  });

  it("sets repeat cards and side-by-side tiles by the card's own width", () => {
    expect(repeatColumns(1, 900)).toBe(1);
    expect(repeatColumns(3, 340)).toBe(2);
    expect(repeatColumns(4, 700)).toBe(4);
    expect(tileColumns(338, 3)).toBe(2);
    expect(tileColumns(120, 2)).toBe(1);
    expect(tileColumns(900, 3)).toBe(3);
    draw(cfg([{ type: "repeat", rows: "recent", columns: 3, items: [{ type: "heading", text: "{payee}" }] }]));
    fireEvent(screen.getByTestId("custom-grid"), "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 340, height: 200 } },
    });
    // Two a row on a phone-width card: Rent and Water share the first row, Phone sits beside an empty cell.
    const rows = screen.getByTestId("custom-grid").children as unknown as { props: { children: unknown[] } }[];
    expect(rows).toHaveLength(2);
  });
});

describe("custom view on the Overview", () => {
  const spec = {
    app: { name: "Home", slug: "home", description: "", icon: "home", iconColor: "blue" },
    collections: [{ key: "bills", label: "Bills", fields: FIELDS }],
  } as unknown as Pick<TemplateSpec, "app" | "collections">;
  const bills = previewTables(spec, sampleRecords(spec, TODAY), TODAY).get("bills")!;

  it("draws the server's query results through the views map, as the Overview hands them", () => {
    const config = cfg([
      { type: "stat", label: "Spent", value: { query: "spent" } },
      { type: "bars", title: "By status", series: "by_status" },
    ]);
    const data = previewCustom(bills, config.queries, TODAY);
    const col = { ...bills.col, createdAt: bills.col.createdAt.toISOString() } as unknown as Collection;
    const viewCtx: RenderCtx<CustomConfig> = {
      componentId: "c9",
      slug: "home",
      title: "Spending",
      config,
      col,
      today: TODAY,
      field: (k) => (k ? col.fields.find((x) => x.key === k) : undefined),
      filters: [],
      f: [],
    };
    const { Render } = VIEWS.custom;
    render(<Render data={data} ctx={viewCtx} />);
    expect(screen.getByTestId("card-c9")).toBeOnTheScreen();
    expect(screen.getByText("Spending")).toBeOnTheScreen();
    const spent = data.spent.kind === "value" ? data.spent.value : NaN;
    expect(screen.getByText(shortOf({ value: spent, field: FIELDS[2] }).short)).toBeOnTheScreen();
    expect(VIEWS.custom.skeleton({ ...config, wide: true })).toEqual({ lines: 4, wide: true });
  });
});
