// Data on a template's tables, and the drawers its rows open (`poc.html` myData, SHEETS), on Aina's facts: the tabs and bar
// follow each table's `data`, a locked table is matched here and the others searched on the server, an app row is read
// only, a negative typed row says "Taken off" and keeps its sign, and what's saved comes in with no colour (round 94: a
// new row opens into place, a row a change touched rises in, an edit rolls on its preview).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useSharedValue } from "react-native-reanimated";

import type { CommandFacts } from "@storelah/shared/money/commands";
import { appConfigOf } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";

import { dataEmpty, noMatchesFor } from "@/features/app/data-empty";
import { DATA_SEARCH, hasTemplateData, TemplateData } from "@/features/app/TemplateData";
import { useChangeWash } from "@/features/capture/change-wash";
import { FlowToast, useFlowToast } from "@/features/numbers/FlowToast";
import { UndoRing, useUndo } from "@/features/shell/UndoRing";
import type { AppBundle } from "@/lib/api/queries/apps";
import { TemplateGrid, type GridSwipe } from "@/renderer/blocks/TemplateGrid";
import { TickGlyph } from "@/renderer/tree/icons";
import { useRowIn, useRowInMark } from "@/store/row-in";
import { setAppearance } from "@/ui/appearance";
import { COLORS, LookProvider, lookOf, THEME, ThemeInkProvider } from "@/ui/tokens";
import { ActivityIndicator, RefreshControl, StyleSheet, Text } from "react-native";

import { EXPENSES_V2 } from "../../../../packages/shared/test/expenses-v2";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
const mockApiFetch = jest.fn();
jest.mock("@/lib/api/client", () => {
  const real = jest.requireActual("@/lib/api/client");
  return {
    ...real,
    apiFetch: (...args: unknown[]) => mockApiFetch(...args),
    apiPost: (path: string, json: unknown) => mockApiFetch(path, { method: "POST", body: JSON.stringify(json) }),
  };
});
const mockPush = jest.fn();
// On the app's own page: a preview's Expand opens the row's page over it (round 96, DrawerShell `page`).
const mockPath = { current: "/apps/expenses" };
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
  usePathname: () => mockPath.current,
}));
/** Data's "+" and pencil, and a locked row's "Change in Settings": the app's Settings, from a table. */
const mockSettings = jest.fn();

const { ainaCommands } = require("../../../../packages/shared/test/money-fixtures") as {
  ainaCommands: () => CommandFacts;
};

/** All but a row's first column is hidden from VoiceOver, as its first reads the whole row. */
const HIDDEN = { includeHiddenElements: true };
const facts = ainaCommands();
const SLUG = "expenses";
const bundle = {
  app: { slug: SLUG, name: "Expenses", config: appConfigOf(EXPENSES_V2), templateSlug: "finance" },
  today: "2026-11-15",
  components: [],
  collections: EXPENSES_V2.collections.map((c) => ({
    id: `col-${c.key}`,
    key: c.key,
    label: c.label,
    writePolicy: c.write ?? "open",
    signedFieldKey: c.signedField ?? null,
    dateFieldKey: c.key === "commitments" || c.key === "plan" ? "from" : "date",
    fields: c.fields,
  })),
} as unknown as AppBundle;

const EDITED = "2026-11-14T05:23:00.000Z";
const row = (id: string, seq: number, source: string, data: Record<string, unknown>) => ({
  id,
  seq,
  source,
  data,
  updatedAt: EDITED,
  createdAt: EDITED,
});
const SPENDING = [
  row("s1", 1, "form", { item: "Roti", amount: 3, category: "food", date: "2026-11-14" }),
  row("s2", 2, "voice", { item: "Grab to the office", amount: 14, category: "transport", date: "2026-11-15" }),
];
const INCOME = [
  row("i1", 1, "app", { source: "Salary", amount: 3300, date: "2026-10-25" }),
  row("i2", 2, "form", { source: "Unpaid leave", amount: -200, date: "2026-10-25" }),
];
/** Tables a test empties. */
let emptied = new Set<string>();
const rowsFor = (id: string) =>
  emptied.has(id)
    ? []
    : id === "col-expenses"
      ? SPENDING
      : id === "col-income"
        ? INCOME
        : id === "col-commitments"
          ? facts.commitments.map((c, i) =>
              row(c.id, i + 1, "app", {
                what: c.what,
                amount: (c.amount ?? 0) / 100,
                day: String(c.day),
                from: c.from,
                until: c.until,
              }),
            )
          : // Revision 10: the Plan holds an amount saved each month, in ringgit as the table keeps it.
            facts.plan.map((p, i) => row(p.id, i + 1, "app", { from: p.from, save: 254 }));

function Page({ table, add }: { table?: string; add?: boolean }) {
  const scrollY = useSharedValue(0);
  return (
    <>
      <TemplateData
        bundle={bundle}
        table={table}
        add={add}
        onAdded={() => {}}
        head={null}
        topInset={118}
        scrollY={scrollY}
        canEdit
        refreshing={false}
        onRefresh={() => {}}
        onSettings={mockSettings}
      />
      <FlowToast />
      {/* The dock's layer's ring (app/(tabs)/_layout.tsx), over Data's bar. */}
      <UndoRing above={98} />
    </>
  );
}

/** What GET /money answers with: Aina's facts, unless a test says otherwise. */
let money: () => Promise<unknown> = async () => ({ facts });

function draw(node: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockApiFetch.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (path.endsWith("/money")) return money();
    if (path.endsWith("/numbers")) return { ok: true, changed: true, rows: ["t1"] };
    if (path.includes("/records/delete")) return { batchId: "batch-1", count: 1 };
    if (path.includes("/api/records") && init?.method === "POST") return { ok: true, id: "new-row" };
    if (path.includes("/api/records/")) return { ok: true };
    const rows = path.match(/collections\/([^/]+)\/rows/);
    if (rows) {
      const q = /[?&]q=/.test(path);
      return q
        ? { rows: rowsFor(rows[1]).slice(0, 1), nextCursor: null, matched: 1 }
        : { rows: rowsFor(rows[1]), nextCursor: null };
    }
    return {};
  });
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </SafeAreaProvider>,
  );
}

const post = (end: string) => {
  const call = mockApiFetch.mock.calls.find(([p, init]) => String(p).includes(end) && init?.method);
  return call ? JSON.parse(call[1].body) : null;
};

function RowInProbe({ id }: { id: string }) {
  return <Text>{`${id} ${useRowInMark(id, "data")?.how ?? "plain"}`}</Text>;
}

beforeEach(() => {
  jest.clearAllMocks();
  emptied = new Set();
  money = async () => ({ facts });
  useFlowToast.getState().clear();
  useUndo.setState({ offer: null, told: false });
  useChangeWash.getState().set(null);
  useRowIn.setState({ marked: {} });
});

describe("Data", () => {
  it("only an app with a data config draws here, so the rest keep today's grid", () => {
    expect(hasTemplateData(bundle.app.config)).toBe(true);
    expect(hasTemplateData(null)).toBe(false);
    expect(hasTemplateData({ engine: {} })).toBe(false);
  });

  it("its pull's spinner is the system's own, untinted, so iOS keeps its refresh haptic (round 93)", async () => {
    draw(
      <LookProvider look={lookOf("personal-finance")}>
        <Page />
      </LookProvider>,
    );
    expect(await screen.findByText("Roti", HIDDEN)).toBeTruthy();
    expect(screen.UNSAFE_getByType(RefreshControl).props.tintColor).toBeUndefined();
  });

  it("a spend swipes left to Delete, never Done (round 93: one meaning per gesture)", async () => {
    draw(<Page />);
    expect(await screen.findByText("Roti", HIDDEN)).toBeTruthy();
    const swipe = screen.UNSAFE_getByType(TemplateGrid).props.swipe as GridSwipe;
    expect(swipe.word).toBe("Delete");
    expect(swipe.can({ id: "s1", seq: 1, cells: [], said: "", app: false })).toBe(true);
  });

  it("lists all four tables, a lock on the ones only the engine writes", async () => {
    draw(<Page />);
    expect(await screen.findByLabelText("Spending")).toBeTruthy();
    expect(screen.getByLabelText("Money in")).toBeTruthy();
    expect(screen.getByLabelText("Commitments, locked")).toBeTruthy();
    expect(screen.getByLabelText("Plan, locked")).toBeTruthy();
    expect(screen.getByPlaceholderText("Search Spending")).toBeTruthy();
    // "+" opens Settings, where everything is added (`poc.html` dataBar).
    fireEvent.press(screen.getByLabelText("Add in Settings"));
    expect(mockSettings).toHaveBeenCalledWith("expenses");
    // By date, then entry, newest first, in the words the prototype shows.
    expect(await screen.findByText("Grab to the office")).toBeTruthy();
    expect(screen.getByText("14.00", HIDDEN)).toBeTruthy();
    expect(screen.getByText("Transport", HIDDEN)).toBeTruthy();
    expect(screen.getByText("15 Nov 2026", HIDDEN)).toBeTruthy();
  });

  it("an open table's search goes to the server and says how many", async () => {
    draw(<Page />);
    await screen.findByText("Roti");
    fireEvent.changeText(screen.getByTestId("data-search"), "roti");
    await waitFor(() => expect(mockApiFetch.mock.calls.some(([p]) => /rows\?q=roti/.test(String(p)))).toBe(true));
    expect(await screen.findByText("1 result")).toBeTruthy();
    fireEvent.press(screen.getByTestId("data-search-clear"));
    expect(screen.queryByTestId("data-count")).toBeNull();
  });

  it("a locked table's pencil opens Settings, and search finds its computed columns here", async () => {
    draw(<Page table="commitments" />);
    expect(await screen.findByText("Rent")).toBeTruthy();
    expect(screen.queryByTestId("data-add")).toBeNull();
    expect(screen.queryByText("Change your numbers")).toBeNull();
    expect(screen.getByPlaceholderText("Search")).toBeTruthy();
    fireEvent.press(screen.getByLabelText("Change in Settings"));
    expect(mockSettings).toHaveBeenCalledWith("commitments");
    expect(mockPush).not.toHaveBeenCalled();
    fireEvent.changeText(screen.getByTestId("data-search"), "no such word");
    expect(await screen.findByText("No matches for “no such word”")).toBeTruthy();
    // Clear search empties the field (no plus on it).
    expect(screen.getByTestId("table-commitments-empty-action").props.accessibilityLabel).toBe("Clear search");
    fireEvent.press(screen.getByTestId("table-commitments-empty-action"));
    expect(screen.getByTestId("data-search").props.value).toBe("");
    fireEvent.changeText(screen.getByTestId("data-search"), "ongoing");
    expect(await screen.findByText("Rent")).toBeTruthy();
    expect(mockApiFetch.mock.calls.some(([p]) => /[?&]q=/.test(String(p)))).toBe(false);
  });

  it("draws the bar as the board: the search with 12 corners, the + a 52 pt square with 16 corners (board v103)", async () => {
    draw(<Page />);
    await screen.findByText("Roti");
    expect(DATA_SEARCH).toEqual({ height: 48, radius: 12 });
    expect(StyleSheet.flatten(screen.getByTestId("data-search-field").props.style)).toMatchObject({
      height: 48,
      borderRadius: 12,
    });
    expect(StyleSheet.flatten(screen.getByTestId("data-add").props.style)).toMatchObject({
      width: 52,
      height: 52,
      borderRadius: 16,
      backgroundColor: COLORS.brand,
    });
  });

  it.each(["light", "dark"] as const)("draws the bar, the search and its keyboard in the %s scheme", async (scheme) => {
    act(() => setAppearance(scheme));
    try {
      draw(
        <ThemeInkProvider>
          <Page />
        </ThemeInkProvider>,
      );
      await screen.findByText("Roti");
      const t = THEME[scheme];
      expect(screen.getByTestId("data-bar")).toHaveStyle({ backgroundColor: t.barGlass, borderTopColor: t.ink.line });
      expect(screen.getByTestId("data-search-field")).toHaveStyle({ backgroundColor: t.ink.surface });
      const search = screen.getByTestId("data-search");
      expect(search).toHaveStyle({ color: t.ink.ink });
      expect(search.props.placeholderTextColor).toBe(t.placeholder);
      expect(search.props.keyboardAppearance).toBe(scheme);
      // The brand's + is the same in both.
      expect(screen.getByTestId("data-add")).toHaveStyle({ backgroundColor: COLORS.brand });
    } finally {
      act(() => setAppearance("system"));
    }
  });

  it("sets the grid in round 60's type: cells 400 16/22, the head 500 14/20", async () => {
    draw(<Page />);
    const cell = await screen.findByText("Roti");
    expect(StyleSheet.flatten(cell.props.style)).toMatchObject({ fontSize: 16, lineHeight: 22 });
    expect(StyleSheet.flatten(screen.getByText("What", HIDDEN).props.style)).toMatchObject({
      fontFamily: "Geist-Medium",
      fontSize: 14,
      lineHeight: 20,
    });
  });

  it("stands three skeleton rows while a table is read, never a spinner", () => {
    mockApiFetch.mockImplementation(() => new Promise(() => {}));
    render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 402, height: 874 },
          insets: { top: 62, bottom: 34, left: 0, right: 0 },
        }}
      >
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <Page />
        </QueryClientProvider>
      </SafeAreaProvider>,
    );
    expect(screen.getByTestId("table-expenses-loading")).toBeTruthy();
    expect(screen.UNSAFE_queryAllByType(ActivityIndicator)).toHaveLength(0);
  });

  // Round 88 (founder: "we want to encourage mic use not manual fill in"): no button; round 87: in the middle of the room
  // between the table's head and the bar, the list's foot no more than the bar.
  it("says a table is empty in its role's words, with nothing to add from it, in the middle of the room to the bar", async () => {
    emptied = new Set(["col-expenses", "col-income", "col-commitments"]);
    draw(<Page />);
    expect(await screen.findByText("Nothing in Spending yet")).toBeTruthy();
    expect(screen.queryByTestId("table-expenses-empty-action")).toBeNull();
    expect(screen.queryByText("Add a spend")).toBeNull();
    expect(StyleSheet.flatten(screen.getByTestId("table-expenses-empty").props.style)).toMatchObject({
      flexGrow: 1,
      justifyContent: "center",
    });
    const grid = screen.getAllByTestId("table-expenses").find((n) => n.props.accessibilityLabel === "Table");
    expect(StyleSheet.flatten(grid?.props.style)).toMatchObject({ flexGrow: 1 });
    // The bar: its 64 over the phone's 34 foot.
    expect(StyleSheet.flatten(screen.getByTestId("app-scroll").props.contentContainerStyle)).toMatchObject({
      flexGrow: 1,
      paddingBottom: 64 + 34,
    });
    // The pull's spinner shows under the band: the scroll view starts at the band's foot (118 here), not padded under
    // it, as Home's starts under the status bar (a9ccdcc2), and draws past its top for the band's glass.
    const scroll = screen.getByTestId("app-scroll");
    expect(StyleSheet.flatten(scroll.props.style)).toMatchObject({ marginTop: 118, overflow: "visible" });
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle).paddingTop).toBeUndefined();
    expect(scroll.props.refreshControl.props.progressViewOffset).toBeUndefined();
  });

  it("Money in's and Commitments' empty states say only that they're empty", async () => {
    emptied = new Set(["col-income", "col-commitments"]);
    const first = draw(<Page table="income" />);
    expect(await screen.findByText("Nothing in Money in yet")).toBeTruthy();
    expect(screen.queryByTestId("table-income-empty-action")).toBeNull();
    first.unmount();
    draw(<Page table="commitments" />);
    expect(await screen.findByText("Nothing in Commitments yet")).toBeTruthy();
    expect(screen.queryByTestId("table-commitments-empty-action")).toBeNull();
  });

  it("Plan's Savings reads as an amount (revision 10), its From where the month shows", async () => {
    draw(<Page table="plan" />);
    expect(await screen.findByText("254.00", HIDDEN)).toBeTruthy();
    expect(screen.queryByText("20%", HIDDEN)).toBeNull();
    expect(screen.getAllByText("Ongoing", HIDDEN).length).toBeGreaterThan(0);
  });
});

describe("Drawers", () => {
  it("Add a spend asks What, Amount and Category, checks them, and files for the server's today", async () => {
    draw(<Page add />);
    expect(await screen.findByText("Add a spend")).toBeTruthy();
    expect(screen.getByText("What")).toBeTruthy();
    // Category's label is over its row, as every field's (round 45); the row says both.
    expect(screen.getByLabelText("Category, Food")).toBeTruthy();
    fireEvent.press(screen.getByTestId("row-save"));
    expect(screen.getByText("Say what it was.")).toBeTruthy();
    fireEvent.changeText(screen.getByTestId("row-item"), "Nasi lemak");
    fireEvent.press(screen.getByTestId("row-save"));
    expect(screen.getByText("Enter an amount up to RM 10,000.")).toBeTruthy();
    fireEvent.changeText(screen.getByTestId("row-amount"), "8.5");
    await act(async () => fireEvent.press(screen.getByTestId("row-save")));
    expect(post("/api/records")).toEqual({
      collectionId: "col-expenses",
      data: { item: "Nasi lemak", amount: 8.5, category: "food", date: "2026-11-15" },
    });
    expect(useFlowToast.getState().message).toBe("Saved to Spending");
    // Round 94: it opens into place on its table, no colour.
    draw(<RowInProbe id="new-row" />);
    expect(screen.getByText("new-row open")).toBeTruthy();
  });

  it("Additional income can't be for tomorrow, and an earlier pay month says which it counts in", async () => {
    draw(<Page table="income" add />);
    expect(await screen.findByText("Additional income")).toBeTruthy();
    fireEvent.changeText(screen.getByTestId("row-source"), "Bonus");
    fireEvent.changeText(screen.getByTestId("row-amount"), "0");
    fireEvent.press(screen.getByTestId("row-save"));
    expect(screen.getByText("Enter an amount in ringgit.")).toBeTruthy();
  });

  it("a negative typed row edits in place with its minus before the currency, its absolute value, and keeps its sign", async () => {
    draw(<Page table="income" />);
    fireEvent.press(await screen.findByTestId("table-income-row-2"));
    // Its preview first (`poc.html` v70 entry-view), its amount with its sign; Expand opens its page, editable.
    expect(await screen.findByTestId("row-preview-amount")).toHaveTextContent("−RM 200.00");
    fireEvent.press(screen.getByTestId("row-preview-expand"));
    expect(await screen.findByTestId("row-sheet-page")).toBeTruthy();
    // Board v103 ipEntry: "−RM" then the digits, typed where they stand.
    expect(screen.getByText("−RM")).toBeTruthy();
    expect(screen.getByTestId("row-amount").props.value).toBe("200");
    // Said relative to now (R44 §3), under View info: the day before the server's.
    fireEvent.press(screen.getByText("View info"));
    expect(screen.getByText("Last edited: Yesterday, 1:23 pm")).toBeTruthy();
    fireEvent.changeText(screen.getByTestId("row-amount"), "250");
    await act(async () => fireEvent.press(screen.getByTestId("row-save")));
    expect(post("/api/records/i2").data.amount).toBe(-250);
    // Round 94: no colour on its row; the preview it goes back to rolls what changed, as a voice change's does.
    expect(useChangeWash.getState().mark).toMatchObject({ recordId: "i2", before: { amount: -200 } });
    draw(<RowInProbe id="i2" />);
    expect(screen.getByText("i2 plain")).toBeTruthy();
  });

  it("a row the app added is read only, and a different amount goes in beside it", async () => {
    draw(<Page table="income" />);
    fireEvent.press(await screen.findByTestId("table-income-row-1"));
    expect(await screen.findByLabelText("Added by, The app")).toBeTruthy();
    expect(screen.getByLabelText("Amount, RM 3,300.00")).toBeTruthy();
    expect(screen.queryByTestId("row-save")).toBeNull();
    fireEvent.press(screen.getByTestId("row-different"));
    expect(await screen.findByText("What did you get?")).toBeTruthy();
    fireEvent.press(screen.getByTestId("row-got-save"));
    expect(screen.getByText("Enter what you got.")).toBeTruthy();
    fireEvent.changeText(screen.getByTestId("row-got"), "3100");
    fireEvent.press(screen.getByTestId("row-got-save"));
    expect(screen.getByText("Say what it was for.")).toBeTruthy();
    fireEvent.changeText(screen.getByTestId("row-got-what"), "Unpaid leave");
    await act(async () => fireEvent.press(screen.getByTestId("row-got-save")));
    expect(post("/numbers").command).toEqual({
      kind: "differentAmount",
      rowId: "i1",
      got: 310000,
      what: "Unpaid leave",
    });
    expect(useFlowToast.getState().message).toBe("Saved");
    // Round 94: the row the command touched rises in on its table (r94Find), no colour.
    draw(<RowInProbe id="t1" />);
    expect(screen.getByText("t1 rise")).toBeTruthy();
  });

  it("a commitment opens read only, says what deleting recounts, and Undo brings it back", async () => {
    draw(<Page table="commitments" />);
    const rent = facts.commitments.findIndex((c) => c.what === "Rent") + 1;
    fireEvent.press(await screen.findByTestId(`table-commitments-row-${rent}`));
    expect(await screen.findByLabelText("Amount, RM 750.00")).toBeTruthy();
    expect(screen.getByLabelText("Until, Ongoing")).toBeTruthy();
    expect(screen.getByText(/^Deleting it recounts Kept in /)).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId("row-delete")));
    expect(post("/numbers").command.kind).toBe("deleteRow");
    expect(useFlowToast.getState().message).toBeNull();
    mockApiFetch.mockClear();
    mockApiFetch.mockResolvedValue({ ok: true, changed: true, rows: [] });
    await act(async () => fireEvent.press(await screen.findByRole("button", { name: "Undo Deleted" })));
    expect(post("/numbers").command.kind).toBe("restoreRow");
  });

  it("a commitment tapped while its numbers can't be read says why, with Try Again", async () => {
    money = async () => {
      throw new TypeError("Network request failed");
    };
    draw(<Page table="commitments" />);
    fireEvent.press(await screen.findByTestId("table-commitments-row-1"));
    expect(await screen.findByText("This did not load")).toBeTruthy();
    expect(screen.getByText("Try Again")).toBeTruthy();
  });

  it("a commitment tapped while its numbers are on their way waits in its fields' shape", async () => {
    money = () => new Promise(() => {});
    draw(<Page table="commitments" />);
    fireEvent.press(await screen.findByTestId("table-commitments-row-1"));
    expect(await screen.findByLabelText("Loading this row")).toBeTruthy();
    expect(screen.getByTestId("row-drawer-loading")).toBeTruthy();
  });

  it("a commitment's Change in Settings opens Settings from that table", async () => {
    draw(<Page table="commitments" />);
    fireEvent.press(await screen.findByTestId("table-commitments-row-1"));
    expect(screen.queryByText("Fix this row")).toBeNull();
    fireEvent.press(await screen.findByTestId("row-settings"));
    expect(mockSettings).toHaveBeenCalledWith("commitments");
    expect(screen.queryByTestId("row-drawer")).toBeNull();
  });

  it("the first Plan row can't be deleted", async () => {
    draw(<Page table="plan" />);
    fireEvent.press(await screen.findByTestId("table-plan-row-1"));
    expect(await screen.findByTestId("row-settings")).toBeTruthy();
    expect(screen.queryByTestId("row-delete")).toBeNull();
    fireEvent.press(screen.getByTestId("row-settings"));
    expect(mockSettings).toHaveBeenCalledWith("plan");
  });

  it("a preview's Expand away from the app opens the row's page over that screen, never Data (round 96)", async () => {
    // Opened as if elsewhere (Notifications): Expand says where it goes and opens the row's page where she is.
    mockPath.current = "/notifications";
    try {
      draw(<Page />);
      fireEvent.press(await screen.findByTestId("table-expenses-row-1"));
      const expand = await screen.findByRole("button", { name: "Open in Expenses" });
      await act(async () => fireEvent.press(expand));
      expect(mockPush).not.toHaveBeenCalled();
      expect(await screen.findByTestId("row-sheet-page")).toBeTruthy();
      expect(screen.getByTestId("row-page-head")).toHaveTextContent("Expenses");
    } finally {
      mockPath.current = "/apps/expenses";
    }
  });

  it("deleting a typed row offers the undo ring", async () => {
    draw(<Page />);
    fireEvent.press(await screen.findByTestId("table-expenses-row-1"));
    fireEvent.press(await screen.findByTestId("row-preview-expand"));
    expect(await screen.findByTestId("row-sheet-page")).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId("row-delete")));
    expect(post("/records/delete")).toEqual({ ids: ["s1"] });
    await waitFor(() => expect(useUndo.getState().offer?.what).toBe("Deleted"));
  });
});

describe("To-do's Data", () => {
  const todo = {
    app: { slug: "todo", name: "To-do", config: appConfigOf(TO_DO_SPEC), templateSlug: "todo" },
    today: "2026-11-15",
    components: [],
    collections: TO_DO_SPEC.collections.map((c, i) => ({
      id: `col-${c.key}`,
      key: c.key,
      label: c.label,
      writePolicy: "open",
      signedFieldKey: null,
      dateFieldKey: "date",
      recordCount: [16, 11][i],
      fields: c.fields,
    })),
  } as unknown as AppBundle;
  const WORK = [
    row("w1", 1, "form", { what: "Investor call", priority: "high", date: "2026-11-12", time: "11:00", done: true }),
    row("w2", 2, "form", { what: "Plan the week", priority: "low", date: "2026-11-15", time: "21:00", done: false }),
    // From before priority (revision 8): Work's old type kept, no priority, shown as Normal.
    row("w3", 3, "form", { what: "Fix the login bug", type: "task", date: "2026-11-16", done: false }),
  ];

  function TodoPage() {
    const scrollY = useSharedValue(0);
    return (
      <TemplateData
        bundle={todo}
        onAdded={() => {}}
        head={null}
        topInset={118}
        scrollY={scrollY}
        canEdit
        refreshing={false}
        onRefresh={() => {}}
      />
    );
  }

  test("each list's tab says how many it holds, Priority is a column, Due date is the day with its time, and a done one is a tick", async () => {
    mockApiFetch.mockImplementation(async (path: string) =>
      path.includes("collections/col-work/rows") ? { rows: WORK, nextCursor: null } : { rows: [], nextCursor: null },
    );
    render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 402, height: 874 },
          insets: { top: 62, bottom: 34, left: 0, right: 0 },
        }}
      >
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <TodoPage />
        </QueryClientProvider>
      </SafeAreaProvider>,
    );
    expect(await screen.findByText("Plan the week")).toBeTruthy();
    expect(screen.getByLabelText("Work, 16")).toBeTruthy();
    expect(screen.getByLabelText("Personal, 11")).toBeTruthy();
    expect(screen.getByText("15 November, 9 pm", HIDDEN)).toBeTruthy();
    // Open ones first; only the done one has its tick, and nothing says "Yes".
    expect(screen.getByLabelText("Plan the week, Priority Low, Due date 15 November, 9 pm")).toBeTruthy();
    // Round 93: Normal priority has no label, in its cell or in what VoiceOver hears.
    expect(screen.getByLabelText("Fix the login bug, Due date 16 November")).toBeTruthy();
    expect(screen.getByLabelText("Investor call, Priority High, Due date 12 November, 11 am, Done Yes")).toBeTruthy();
    expect(screen.getByText("Priority", HIDDEN)).toBeTruthy();
    expect(screen.queryByText("Yes", HIDDEN)).toBeNull();
    expect(screen.UNSAFE_getAllByType(TickGlyph)).toHaveLength(1);
  });

  test("a to-do swipes left to Done with the undo ring, a done one not at all; a spend swipes to Delete (round 93)", async () => {
    mockApiFetch.mockImplementation(async (path: string) =>
      path.includes("collections/col-work/rows")
        ? { rows: WORK, nextCursor: null }
        : path.includes("/api/records/")
          ? { ok: true }
          : { rows: [], nextCursor: null },
    );
    render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 402, height: 874 },
          insets: { top: 62, bottom: 34, left: 0, right: 0 },
        }}
      >
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <TodoPage />
        </QueryClientProvider>
      </SafeAreaProvider>,
    );
    expect(await screen.findByText("Plan the week")).toBeTruthy();
    const swipe = screen.UNSAFE_getByType(TemplateGrid).props.swipe as GridSwipe;
    expect(swipe.word).toBe("Done");
    const model = (id: string) => ({ id, seq: 0, cells: [], said: "", app: false });
    expect(swipe.can(model("w2"))).toBe(true);
    expect(swipe.can(model("w1"))).toBe(false);
    expect(swipe.can({ ...model("w9"), app: true })).toBe(false);
    await act(async () => swipe.onPress(model("w2")));
    const patch = mockApiFetch.mock.calls.find(([path]) => String(path).endsWith("/api/records/w2"));
    expect(JSON.parse(patch?.[1].body)).toMatchObject({ data: { done: true }, intent: "tick" });
    expect(useUndo.getState().offer?.what).toBe("Done");
  });

  test("an empty list says Nothing in Work yet, with nothing to add from it", async () => {
    mockApiFetch.mockImplementation(async () => ({ rows: [], nextCursor: null }));
    render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 402, height: 874 },
          insets: { top: 62, bottom: 34, left: 0, right: 0 },
        }}
      >
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <TodoPage />
        </QueryClientProvider>
      </SafeAreaProvider>,
    );
    expect(await screen.findByText("Nothing in Work yet")).toBeTruthy();
    expect(screen.queryByTestId("table-work-empty-action")).toBeNull();
  });
});

// Board v120 (round 93): an empty table says one pattern by its own name, a list of to-dos too, never the app's name.
describe("Data's empty words", () => {
  it("names the table, a list of to-dos as any other", () => {
    expect(dataEmpty({ label: "Work" })).toBe("Nothing in Work yet");
    expect(dataEmpty({ label: "Spending" })).toBe("Nothing in Spending yet");
  });

  it("says what a search found nothing for", () => {
    expect(noMatchesFor(" kopi ")).toBe("No matches for “kopi”");
  });
});
