import CancelCircleIcon from "@hugeicons/core-free-icons/CancelCircleIcon";
import HelpCircleIcon from "@hugeicons/core-free-icons/HelpCircleIcon";
import MinusSignIcon from "@hugeicons/core-free-icons/MinusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { RefreshControl, StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { NEEDS_NOTICE, type CaptureCard } from "@storelah/shared/capture/queue-core";

import { UPGRADES_SOON, UpgradeSheet } from "@/features/capture/UpgradeSheet";
import { HomeScreen, SHELF_END_SLACK } from "@/features/home/HomeScreen";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { treeStore } from "@/renderer/tree/store";
import { qk } from "@/lib/api/queries/keys";
import { useDockStore } from "@/store/dock";
import { useHomeStore } from "@/store/home";
import { useLanding } from "@/store/landing";
import { TEXT_SCALE_CAP } from "@/ui/Text";
import { setAppearance } from "@/ui/appearance";
import { COLORS, THEME, ThemeInkProvider } from "@/ui/tokens";

const mockPush = jest.fn();
const mockListeners: Record<string, ((e: { data?: { closing?: boolean } }) => void)[]> = {};
const mockNavigation = {
  addListener: (type: string, cb: (e: { data?: { closing?: boolean } }) => void) => {
    (mockListeners[type] ??= []).push(cb);
    return () => {
      mockListeners[type] = mockListeners[type].filter((l) => l !== cb);
    };
  },
};
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
  useNavigation: () => mockNavigation,
  useFocusEffect: function useFocusEffect(effect: () => void | (() => void)) {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(() => effect(), [effect]);
  },
}));
// An iPhone's 393 × 852 pt screen (the sheet's cap and Today's room are measured against it).
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({ width: 393, height: 852, scale: 3, fontScale: 1 }),
}));
jest.mock("@/lib/auth/session", () => ({ useSession: () => ({ state: "ready" }) }));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "") } }));

let mockPhase: "idle" | "recording" = "idle";
let mockCards: CaptureCard[] = [];
jest.mock("@/features/capture/Dock", () => {
  const { makeMutable } = jest.requireActual<typeof import("react-native-reanimated")>("react-native-reanimated");
  const meter = { levels: makeMutable([]), shift: makeMutable(1) };
  return { useDock: () => ({ phase: mockPhase, queue: null, meter }) };
});
jest.mock("@/features/capture/queue", () => ({ useCaptureCards: () => mockCards }));
// The due badges read the clock: pinned to 10:00 on TODAY.
jest.mock("@storelah/shared/render/due", () => ({
  ...jest.requireActual("@storelah/shared/render/due"),
  appNow: () => "2026-10-16T10:00",
}));

const ISO = "2026-10-01T00:00:00Z";
const field = (key: string, type: string, position: number, options: Record<string, unknown> = {}) => ({
  id: key,
  key,
  label: key,
  type,
  options,
  required: false,
  description: "",
  position,
});
const app = (slug: string, name: string, icon: string) => ({
  id: `app-${slug}`,
  slug,
  name,
  description: "",
  color: null,
  themed: false,
  icon,
  iconColor: null,
  createdAt: ISO,
});
const expenses = {
  id: "c-exp",
  appId: "app-money",
  key: "expenses",
  label: "Expenses",
  description: "",
  dateFieldKey: "date",
  position: 0,
  createdAt: ISO,
  fields: [
    field("date", "date", 0),
    field("item", "text", 1),
    field("amount", "currency", 2, { currency: "MYR" }),
    field("payment", "select", 3, { choices: [{ value: "cash", label: "Cash" }] }),
  ],
};
const tasks = {
  ...expenses,
  id: "c-tasks",
  appId: "app-todos",
  key: "tasks",
  dateFieldKey: null,
  fields: [
    field("task", "text", 0),
    field("due", "date", 1),
    field("status", "select", 2, {
      choices: [
        { value: "todo", label: "To do" },
        { value: "done", label: "Done" },
      ],
    }),
  ],
};
const comp = (id: string, type: string, config: Record<string, unknown>) => ({
  id,
  type,
  version: 1,
  title: id,
  config,
  position: 0,
});
const TODAY = "2026-10-16";

let mockPending: { captureId: string; transcript: string }[] = [];
/** Today's entries the summary returns (one by default). */
let todayRows: { id: string; seq: number; source: string; data: Record<string, unknown> }[] | null = null;
let seedSummary = true;
/** The expenses table's first page of rows (newest first), seeded as read; left unseeded, it is read when asked. */
let tableRows: { id: string; seq: number; source: string; data: Record<string, unknown> }[] | null = null;
/** The table's entry count, its summary's total. */
let moneyTotal = 19;
/** The to-do app's Overview batch (its list): left unseeded, its list is still loading. */
let seedTodos = true;
/** Money's Overview has a figure card, so its glance reads the batch (left unseeded). */
let moneyGlance = false;
/** The to-do app is made from the To-do template: its band and sheet read a to-do widget (a done flag and when). */
let widgetTodos = false;
/** Money has `layout.home.entries`: its rows read as the prototype's. */
let entriesLayout = false;
/** The apps are kept on the phone from before; left unseeded, Home reads them. */
let appsKept = true;
const flagTasks = {
  ...tasks,
  fields: [
    field("task", "text", 0),
    field("due", "date", 1),
    field("done", "boolean", 2),
    field("done_at", "datetime", 3),
  ],
};
const todoWidget = comp("today", "widget", {
  collection: "tasks",
  kind: "open_items",
  titleField: "task",
  dueField: "due",
  doneField: "done",
  doneAtField: "done_at",
  status: "overdue",
  home: { order: 1, rows: 3, unit: " left" },
  page: false,
});
const openTask = (id: string, title: string, due: string) => ({
  id,
  title,
  due,
  time: null,
  done: false,
  doneAt: null,
});
function seed() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (appsKept)
    client.setQueryData(qk.apps, {
      apps: [
        { ...app("money", "Money", "wallet"), collections: [expenses] },
        { ...app("todos", "To-dos", "check"), collections: [tasks] },
      ],
    });
  const bundle = (a: ReturnType<typeof app> & { config?: unknown }, cols: unknown[], components: unknown[]) => ({
    app: a,
    collections: cols,
    components,
    theme: { name: null, chart: [], tokens: {} },
    views: ["overview", "data"],
    today: TODAY,
  });
  client.setQueryData(
    qk.app("money"),
    bundle(
      {
        ...app("money", "Money", "wallet"),
        config: entriesLayout
          ? {
              layout: {
                home: { entries: { table: "expenses", title: "item", value: [{ field: "amount" }], day: "date" } },
              },
            }
          : null,
      },
      [expenses],
      [comp("spent", moneyGlance ? "summary_card" : "table", { collection: "expenses" })],
    ),
  );
  if (widgetTodos) {
    client.setQueryData(qk.apps, {
      apps: [
        { ...app("money", "Money", "wallet"), collections: [expenses] },
        { ...app("todos", "To-dos", "check"), collections: [flagTasks] },
      ],
    });
    client.setQueryData(qk.app("todos"), bundle(app("todos", "To-dos", "check"), [flagTasks], [todoWidget]));
    client.setQueryData(qk.appData("todos", []), {
      components: {
        today: {
          ok: true,
          data: {
            kind: "open_items",
            items: [openTask("t1", "Renew road tax", "2026-10-17"), openTask("t2", "Pay TNB", "2026-10-18")],
            total: 2,
            any: true,
          },
        },
      },
      today: TODAY,
      filters: [],
    });
  } else
    client.setQueryData(
      qk.app("todos"),
      bundle(
        app("todos", "To-dos", "check"),
        [tasks],
        [
          comp("next", "upcoming", {
            collection: "tasks",
            dateField: "due",
            titleField: "task",
            statusField: "status",
            doneValue: "done",
          }),
        ],
      ),
    );
  // The to-do list is the Upcoming card's own rows, from the Overview batch.
  if (seedTodos && !widgetTodos)
    client.setQueryData(qk.appData("todos", []), {
      components: {
        next: {
          ok: true,
          data: [
            {
              id: "t1",
              title: "Renew road tax",
              date: "2026-10-17",
              time: null,
              status: "todo",
              overdue: false,
              total: 4,
            },
          ],
        },
      },
      today: TODAY,
      filters: [],
    });
  // Today's entries and the day's sum come with the table's summary (todayEntries on the server).
  if (seedSummary)
    client.setQueryData(qk.collectionSummary("c-exp"), {
      total: moneyTotal,
      pending: mockPending,
      today: {
        rows: todayRows ?? [
          { id: "r1", seq: 19, source: "form", data: { date: TODAY, item: "Teh tarik", amount: 2, payment: "cash" } },
        ],
        sum: 121,
      },
    });
  if (tableRows)
    client.setQueryData(qk.collectionRows("c-exp"), {
      pages: [{ rows: tableRows, nextCursor: null }],
      pageParams: [null],
    });
  client.setQueryData(qk.collectionSummary("c-tasks"), { total: 7, pending: [], today: { rows: [], sum: null } });
  return client;
}

const metrics = { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 59, bottom: 34, left: 0, right: 0 } };
let client: QueryClient | null = null;
/** Home, and anything drawn over it (`over`: a sheet). */
function show(over?: ReactNode) {
  client = seed();
  const qc = client;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SafeAreaProvider initialMetrics={metrics}>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    </SafeAreaProvider>
  );
  return render(
    <>
      <HomeScreen />
      {over}
    </>,
    { wrapper },
  );
}

afterEach(() => {
  client?.clear();
  client = null;
  jest.restoreAllMocks();
});

beforeEach(() => {
  mockPhase = "idle";
  mockCards = [];
  mockPending = [];
  seedSummary = true;
  seedTodos = true;
  moneyGlance = false;
  entriesLayout = false;
  appsKept = true;
  widgetTodos = false;
  todayRows = null;
  tableRows = null;
  moneyTotal = 19;
  mockPush.mockClear();
  useHomeStore.setState({ focused: false, slug: null, appsPage: false, shown: null });
  useDockStore.getState().reset();
});

type ReactTestInstance = ReturnType<typeof screen.getByTestId>;

describe("Home", () => {
  it("shows the first app's Today, and opens the app and its full list", () => {
    show();
    expect(useHomeStore.getState().focused).toBe(true);
    expect(screen.getByTestId("home-title")).toHaveTextContent("Money");
    expect(screen.getByText("Teh tarik")).toBeOnTheScreen();
    expect(screen.getByText("Cash")).toBeOnTheScreen();
    fireEvent(screen.getByRole("button", { name: "Open Money" }), "accessibilityAction", {
      nativeEvent: { actionName: "activate" },
    });
    // Out of the sheet: the page fades in over it (app/(tabs)/apps/_layout.tsx reads `from`).
    expect(mockPush).toHaveBeenLastCalledWith("/apps/money?from=sheet");
    fireEvent(screen.getByRole("link", { name: "All 19 in Expenses" }), "accessibilityAction", {
      nativeEvent: { actionName: "activate" },
    });
    // My data on the table the link names, whichever one was picked there last.
    expect(mockPush).toHaveBeenLastCalledWith("/apps/money?view=data&table=expenses");
  });

  it("shows a tapped detail on Home itself, hides it at the next touch, and clears it on leaving", () => {
    const view = show();
    const tip = { text: "Spent so far this pay month", x: 40, y: 300, width: 120, height: 20 };
    act(() => treeStore("money").getState().setTip(tip));
    expect(screen.getByText("Spent so far this pay month")).toBeOnTheScreen();
    fireEvent(screen.getByTestId("home-screen"), "touchStart");
    expect(treeStore("money").getState().tip).toBeNull();
    expect(screen.queryByTestId("tree-tip")).toBeNull();
    act(() => treeStore("money").getState().setTip(tip));
    view.unmount();
    expect(treeStore("money").getState().tip).toBeNull();
  });

  it("holds its words to TEXT_SCALE_CAP under Dynamic Type, so the largest sizes are not cut off", () => {
    show();
    for (const text of [
      screen.getByText("Teh tarik"),
      screen.getByText("Cash"),
      screen.getByText("Entries"),
      screen.getByTestId("home-title"),
    ])
      expect(text.props.maxFontSizeMultiplier).toBe(TEXT_SCALE_CAP);
  });

  it("lists every entry on the page's one list, the app half scrolling with it", () => {
    todayRows = Array.from({ length: 8 }, (_, i) => ({
      id: `r${i}`,
      seq: 20 - i,
      source: "form",
      data: { date: TODAY, item: `Entry ${i}`, amount: 2, payment: "cash" },
    }));
    show();
    expect(screen.queryAllByText(/^Entry \d$/)).toHaveLength(8);
    expect(screen.getByTestId("home-sheet")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-band")).toBeNull();
    // Room under the last row, clear of the floating bar (`poc.html` .paper).
    expect(screen.getByTestId("home-scroll").props.contentContainerStyle).toEqual(
      expect.objectContaining({ paddingBottom: 130 }),
    );
  });

  it("draws Entries on blue paper with a torn top, its rows 56 high", () => {
    show();
    // The tear is white down to its teeth, cut over the paper behind it: Expenses' blue (each app's look: To-do's orange).
    expect(screen.getByTestId("home-paper-top")).toHaveStyle({ height: 18 });
    expect(screen.getByTestId("home-screen")).toHaveStyle({ backgroundColor: COLORS.paper });
    expect(screen.getByText("Entries")).toHaveStyle({ fontSize: 26, lineHeight: 32, color: COLORS.paperInk });
    expect(screen.getByText("Teh tarik")).toHaveStyle({ fontSize: 18, lineHeight: 24 });
    expect(within(screen.getByTestId("home-today-row-r1")).getByTestId("entry-row")).toHaveStyle({ minHeight: 56 });
  });

  it("pulls the row's day and value from layout.home.entries, and draws no check for it", async () => {
    entriesLayout = true;
    tableRows = [
      { id: "e1", seq: 3, source: "form", data: { date: TODAY, item: "Teh ais", amount: 5, payment: "cash" } },
      {
        id: "e2",
        seq: 2,
        source: "form",
        data: { date: "2026-10-15", item: "Grab home", amount: 18, payment: "cash" },
      },
      {
        id: "e3",
        seq: 1,
        source: "form",
        data: { date: "2026-10-13", item: "Nasi lemak", amount: 9, payment: "cash" },
      },
    ];
    show();
    expect(screen.getByText("Teh ais")).toBeOnTheScreen();
    expect(screen.getByText("Today")).toBeOnTheScreen();
    expect(screen.getByText("Yesterday")).toBeOnTheScreen();
    expect(screen.getByText("Tue 13 Oct")).toBeOnTheScreen();
    expect(screen.queryByText("Cash")).toBeNull();
    expect(screen.queryByTestId(/^home-today-done-/)).toBeNull();
  });

  /** "Open" on an app's poster, or a capture landing in it: Home goes to that app's page. */
  const openApp = (slug: string) => act(() => useHomeStore.getState().select(slug));
  const back = () =>
    act(() => {
      fireEvent(screen.getByRole("button", { name: "Back to Home" }), "accessibilityAction", {
        nativeEvent: { actionName: "activate" },
      });
    });

  it("an app's Home page: a round back button and its name, no pager, dots or ‹ ›; back returns to the Shelf", () => {
    show();
    // An app's name as the Large Title, no logo beside it and no date under it.
    expect(screen.queryByTestId("home-sphere")).toBeNull();
    expect(screen.queryByTestId("home-date")).toBeNull();
    expect(screen.getByTestId("home-title")).toHaveTextContent("Money");
    // Bold, as the board's 700 (B4's FONTS.bold).
    expect(StyleSheet.flatten(screen.getByTestId("home-title").props.style)).toMatchObject({
      fontFamily: "Geist-Bold",
      fontSize: 34,
      lineHeight: 41,
    });
    // `.hbk`: 44 round, the page's grey.
    expect(StyleSheet.flatten(screen.getByTestId("home-back").props.style)).toMatchObject({
      width: 44,
      height: 44,
      backgroundColor: COLORS.surface,
    });
    // The old sideways pager is gone: one app at a time.
    expect(screen.queryByTestId("home-pager")).toBeNull();
    expect(screen.queryByTestId("home-dots")).toBeNull();
    expect(screen.queryByRole("button", { name: "Previous page" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
    expect(screen.queryByTestId("home-apps-page")).toBeNull();
    back();
    expect(useHomeStore.getState().appsPage).toBe(true);
    expect(screen.getByTestId("home-apps-page")).toBeOnTheScreen();
    expect(screen.getByTestId("home-wordmark")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-back")).toBeNull();
    openApp("todos");
    expect(useHomeStore.getState()).toMatchObject({ slug: "todos", appsPage: false });
    expect(screen.getByTestId("home-title")).toHaveTextContent("To-dos");
    expect(screen.queryByText("New app")).toBeNull();
  });

  it("opens on the Shelf: the wordmark 12% larger on the title's line, on the page's white, and no app's page", () => {
    useHomeStore.setState({ appsPage: true });
    show();
    expect(screen.getByTestId("home-wordmark")).toBeOnTheScreen();
    expect(StyleSheet.flatten(screen.getByTestId("home-title").props.style)).toMatchObject({
      height: 41,
      paddingTop: 4.26,
    });
    expect(StyleSheet.flatten(screen.getByTestId("home-screen").props.style).backgroundColor).toBe("#ffffff");
    expect(screen.getByTestId("home-apps-page")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-open")).toBeNull();
    expect(screen.queryByTestId("home-back")).toBeNull();
    expect(screen.queryByText("Entries")).toBeNull();
    // One poster an app, then the Templates tile; a dot each. No app here is Expenses, so its Set up poster leads (round 93).
    expect(screen.getByTestId("home-poster-money")).toBeOnTheScreen();
    expect(screen.getByTestId("home-poster-todos")).toBeOnTheScreen();
    const dots = within(screen.getByTestId("home-shelf-dots"));
    expect(dots.getAllByRole("tab").map((t) => t.props.accessibilityLabel)).toEqual([
      "Expenses",
      "Money",
      "To-dos",
      "Templates",
    ]);
    // A poster opens the app's page (v88): Home stays on the Shelf, and no tap reaches the app's Home page.
    act(() => {
      fireEvent(screen.getByTestId("home-poster-money"), "accessibilityAction", {
        nativeEvent: { actionName: "activate" },
      });
    });
    expect(mockPush).toHaveBeenLastCalledWith("/apps/money");
    expect(useHomeStore.getState()).toMatchObject({ appsPage: true });
    expect(screen.queryByTestId("home-back")).toBeNull();
  });

  it("pulls to refresh on the Shelf: every read Home draws from, the system's untinted spinner (round 93)", async () => {
    useHomeStore.setState({ appsPage: true });
    show();
    const pull = screen.UNSAFE_getByType(RefreshControl);
    expect(pull.props.refreshing).toBe(false);
    // The spinner comes in at the top of the Shelf's scroll view, so that starts under the status bar's solid strip,
    // not behind it (the simulator showed none: iOS didn't move it by progressViewOffset), and its content moves up as
    // far, so the page rests where it did.
    expect(pull.props.progressViewOffset).toBeUndefined();
    expect(StyleSheet.flatten(screen.getByTestId("home-shelf-page").props.style)).toMatchObject({
      marginTop: metrics.insets.top,
    });
    expect(StyleSheet.flatten(screen.getByTestId("home-shelf-content").props.style)).toMatchObject({
      marginTop: -metrics.insets.top,
    });
    expect(StyleSheet.flatten(screen.getByTestId("home-status-bar").props.style)).toMatchObject({
      height: metrics.insets.top,
    });
    expect(pull.props.tintColor).toBeUndefined();
    expect(pull.props.title).toBeUndefined();
    const invalidate = jest.spyOn(client!, "invalidateQueries");
    act(() => pull.props.onRefresh());
    expect(screen.UNSAFE_getByType(RefreshControl).props.refreshing).toBe(true);
    const keys = invalidate.mock.calls.map(([filters]) => JSON.stringify(filters?.queryKey));
    expect(keys).toEqual([JSON.stringify(qk.apps), JSON.stringify(qk.homeNow), JSON.stringify(qk.collections)]);
    await waitFor(() => expect(screen.UNSAFE_getByType(RefreshControl).props.refreshing).toBe(false));
  });

  it("starts each account on its apps page, and an app selected lands on that app", () => {
    act(() => useHomeStore.getState().reset());
    expect(useHomeStore.getState()).toMatchObject({ slug: null, appsPage: true });
    show();
    expect(screen.getByTestId("home-wordmark")).toBeOnTheScreen();
    // Only the capture flow selects an app (a capture decided for it; setup's Start lands on the Shelf): Home is on it.
    act(() => useHomeStore.getState().select("todos"));
    expect(useHomeStore.getState().appsPage).toBe(false);
    expect(screen.getByTestId("home-title")).toHaveTextContent("To-dos");
  });

  it("says what the upgrade sheet's Upgrade says on the Shelf, over the dock, in the app's one toast (round 88)", () => {
    useHomeStore.setState({ appsPage: true });
    const quota = {
      quota: "ingest",
      label: "Entries",
      used: 200,
      limit: 200,
      resetsAt: "2099-01-04T16:00:00.000Z",
    } as const;
    const onClose = jest.fn();
    // The sheet as the dock draws it over Home: Upgrade closes it and says upgrades open soon.
    show(<UpgradeSheet quota={quota} onClose={onClose} />);
    expect(screen.getByTestId("home-shelf-page")).toBeOnTheScreen();
    expect(screen.queryByTestId("flow-toast")).toBeNull();
    fireEvent.press(screen.getByTestId("upgrade-sheet-upgrade"));
    expect(onClose).toHaveBeenCalled();
    expect(within(screen.getByTestId("flow-toast")).getByText(UPGRADES_SOON)).toBeOnTheScreen();
    expect(screen.getAllByTestId("flow-toast")).toHaveLength(1);
    act(() => useFlowToast.getState().clear());
  });

  it("lets a capture made on the apps page show as the floating cards do with no app in view", () => {
    useHomeStore.setState({ appsPage: true });
    mockCards = [{ key: "k1", kind: "text", heard: "kopi", state: "thinking", stage: "understanding", createdAt: 0 }];
    show();
    expect(screen.getByTestId("home-wordmark")).toBeOnTheScreen();
    expect(useHomeStore.getState().inline).toBe(false);
    expect(screen.queryByText("“kopi”")).toBeNull();
  });

  it("stays on the Shelf for a capture made there, gliding to the app it was saved in (board v92)", () => {
    useHomeStore.setState({ appsPage: true, glide: null });
    mockCards = [
      {
        key: "k1",
        kind: "text",
        heard: "buy milk",
        state: "filed",
        stageDetail: { appSlug: "todos" },
        createdAt: Date.now() + 1000,
      } as CaptureCard,
    ];
    show();
    expect(useHomeStore.getState()).toMatchObject({ appsPage: true, glide: { slug: "todos" } });
    expect(screen.getByTestId("home-wordmark")).toBeOnTheScreen();
  });

  it("clamps the page when an app is deleted: off a deleted app onto the last app left", async () => {
    show();
    openApp("todos");
    expect(screen.getByTestId("home-title")).toHaveTextContent("To-dos");
    const apps = client?.getQueryData<{ apps: { slug: string }[] }>(qk.apps)?.apps ?? [];
    act(() => client?.setQueryData(qk.apps, { apps: apps.filter((a) => a.slug !== "todos") }));
    await waitFor(() => expect(screen.getByTestId("home-title")).toHaveTextContent("Money"));
    // Back on the Shelf, one poster and the Templates tile.
    back();
    expect(screen.queryByTestId("home-poster-todos")).toBeNull();
    const dots = within(screen.getByTestId("home-shelf-dots"));
    expect(dots.getAllByRole("tab").map((t) => t.props.accessibilityLabel)).toEqual(["Expenses", "Money", "Templates"]);
  });

  it("with no apps Home is the Shelf alone: Expenses' Set up poster and the Templates tile, no reminders line, no list", async () => {
    show();
    act(() => client?.setQueryData(qk.apps, { apps: [] }));
    await waitFor(() => expect(screen.getByTestId("home-apps-page")).toBeOnTheScreen());
    expect(screen.queryByTestId("home-pager")).toBeNull();
    expect(screen.getByRole("button", { name: "Templates, ready-made apps" })).toBeOnTheScreen();
    expect(screen.queryByTestId("home-reminders-line")).toBeNull();
    expect(screen.getAllByTestId(/^home-poster-/).map((p) => p.props.testID)).toEqual(["home-poster-setup"]);
    expect(screen.queryByText("Recently added")).toBeNull();
  });

  it("with the apps unread and failing, Home is the Shelf saying so with Try Again, never a block waiting forever", async () => {
    appsKept = false;
    const before = globalThis.fetch;
    const fetchMock = jest.fn(async (input: RequestInfo | URL) =>
      /\/api\/apps$/.test(String(input))
        ? new Response(JSON.stringify({ error: "Could not load your apps. Try again." }), { status: 503 })
        : new Promise<Response>(() => {}),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    try {
      useHomeStore.setState({ slug: "money", appsPage: false });
      show();
      const error = await screen.findByTestId("home-apps-list-error");
      expect(screen.getByTestId("home-shelf-page")).toBeOnTheScreen();
      expect(within(error).getByText("Your apps did not load")).toBeOnTheScreen();
      expect(screen.queryByTestId("home-shelf-loading", { includeHiddenElements: true })).toBeNull();
      expect(screen.queryByTestId("messages")).toBeNull();
      expect(screen.queryByTestId("home-sheet")).toBeNull();
      const reads = fetchMock.mock.calls.length;
      await act(async () => fireEvent.press(within(error).getByText("Try Again")));
      await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(reads));
      expect(String(fetchMock.mock.calls.at(-1)?.[0])).toMatch(/\/api\/apps$/);
    } finally {
      globalThis.fetch = before;
    }
  });

  it("opens another app's page and lists its open tasks", () => {
    show();
    openApp("todos");
    expect(useHomeStore.getState().slug).toBe("todos");
    expect(screen.getByTestId("home-title")).toHaveTextContent("To-dos");
    expect(screen.getByText("Entries")).toBeOnTheScreen();
    expect(screen.queryByText("4 open")).toBeNull();
    // The sheet's glance draws the same Upcoming card: the list has its rows too.
    const row = within(screen.getByTestId("home-today-row-t1"));
    expect(row.getByText("Renew road tax")).toBeOnTheScreen();
    // Due tomorrow (a date, no time): a day left, in grey.
    expect(row.getByText("1d left")).toBeOnTheScreen();
    // The card's rows come from the Overview batch: the to-do table itself is never paged through.
    expect(client?.getQueryState(qk.collectionRows("c-tasks"))?.dataUpdatedAt ?? 0).toBe(0);
    expect(client?.getQueryState(qk.collectionRows("c-tasks"))?.fetchStatus ?? "idle").toBe("idle");
  });

  it.each(["light", "dark"] as const)("draws an app's Home page on the page's colours, %s", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    client = seed();
    const qc = client;
    render(
      <ThemeInkProvider>
        <HomeScreen />
      </ThemeInkProvider>,
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <SafeAreaProvider initialMetrics={metrics}>
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
          </SafeAreaProvider>
        ),
      },
    );
    try {
      expect(screen.getByTestId("home-sheet")).toHaveStyle({ backgroundColor: t.ink.bg });
      expect(screen.getByTestId("home-back")).toHaveStyle({ backgroundColor: t.ink.surface });
      expect(screen.getByTestId("home-title")).toHaveStyle({ color: t.ink.ink });
      expect(screen.getByTestId("home-open")).toHaveStyle({
        borderColor: t.ink.lineStrong,
        backgroundColor: t.ink.surface,
      });
      // The torn top's teeth are cut from the page's own colour, the paper showing through them.
      const tear = screen.getByTestId("home-paper-top");
      expect(tear).toHaveStyle({ backgroundColor: "transparent" });
      expect(tear.findAll((n) => n.props.d !== undefined)[0]?.props.fill).toBe(t.ink.bg);
    } finally {
      act(() => setAppearance("system"));
    }
  });

  it("ends the sheet with the Open pill, the app named only for VoiceOver, and no date line", () => {
    show();
    expect(screen.queryByTestId("home-date")).toBeNull();
    expect(StyleSheet.flatten(screen.getByTestId("home-open").props.style)).toMatchObject({
      height: 44,
      borderRadius: 999,
    });
    expect(within(screen.getByTestId("home-open")).getByText("Open")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Open Money" })).toBeOnTheScreen();
    expect(screen.queryByText("Open Money")).toBeNull();
    expect(screen.queryByText("View more")).toBeNull();
  });

  it("titles the list Entries, with the table's count beside it as a link to its full list", () => {
    show();
    const today = screen;
    expect(today.getByTestId("home-today-head")).toHaveTextContent(/^Entries$/);
    expect(within(today.getByTestId("home-today-all")).getByText("19")).toBeOnTheScreen();
    // On the heading's one line: as tall as it, so the head stays one line high.
    expect(today.getByTestId("home-today-all")).toHaveStyle({ height: 30 });
    expect(today.queryByText(/Today ·/)).toBeNull();
    expect(today.queryByText("Expenses")).toBeNull();
    expect(today.queryByText(/logs?/i)).toBeNull();
  });

  // `poc.html` v70: no loading row in any list. A capture on its way is the floating card over Home, never a row.
  it("draws no row for a capture on its way: it is the floating card's", () => {
    mockCards = [
      {
        key: "k1",
        kind: "text",
        heard: "teh tarik ringgit two",
        state: "thinking",
        stage: "understanding",
        createdAt: 0,
      },
    ];
    show();
    expect(screen.queryByTestId("job-card-k1")).toBeNull();
    expect(screen.queryByText("“teh tarik ringgit two”")).toBeNull();
    expect(screen.queryByText("Understanding what you want")).toBeNull();
    expect(screen.queryByTestId("home-ring")).toBeNull();
  });

  it("leaves a capture that ended without a save to its floating card: no row on Today", () => {
    mockCards = [
      { key: "n", kind: "text", heard: "twenty", state: "failed", held: true, needs: "choose", createdAt: 0 },
      { key: "f", kind: "text", heard: "zxq", state: "failed", error: "Nothing was heard.", createdAt: 0 },
    ];
    show();
    expect(screen.queryByTestId("job-card-n")).toBeNull();
    expect(screen.queryByTestId("job-card-f")).toBeNull();
    expect(screen.queryByText(/Couldn't save/)).toBeNull();
  });

  it("draws no row for an entry being saved, its own or one from elsewhere", () => {
    mockCards = [
      {
        key: "k1",
        kind: "text",
        heard: "teh tarik ringgit two",
        state: "thinking",
        captureId: "cap-1",
        stage: "routed",
        stageDetail: { app: "Money", appSlug: "money" },
        createdAt: 0,
      },
    ];
    mockPending = [
      { captureId: "cap-1", transcript: "teh tarik ringgit two" },
      { captureId: "cap-2", transcript: "kopi o one fifty" },
    ];
    show();
    expect(screen.queryByText("“teh tarik ringgit two”")).toBeNull();
    expect(screen.queryByText("“kopi o one fifty”")).toBeNull();
    expect(screen.queryByText("Saving to Money")).toBeNull();
    expect(screen.queryByText("Saving…")).toBeNull();
  });

  it("sets down a saved capture at the top of the list as its saved row, hidden until its card reaches it", () => {
    const saved = {
      key: "s1",
      kind: "text",
      heard: "teh tarik ringgit two",
      state: "filed",
      captureId: "cap-1",
      createdAt: 0,
      result: {
        capture: { entries: [{ item: "Teh tarik", amount: 2 }] },
        collection: { label: "Expenses", appSlug: "money", fields: [{ key: "item", type: "text" }] },
      },
    } as unknown as CaptureCard;
    mockCards = [saved];
    show();
    // Saved but its card has not come down yet: no row.
    expect(screen.queryByTestId("job-card-s1")).toBeNull();
    // Home tells the card the list is there to set it down in.
    expect(useHomeStore.getState()).toMatchObject({ focused: true, inline: true, shown: "money" });
    act(() => useLanding.getState().set("s1"));
    const row = screen.getByTestId("job-card-s1", { includeHiddenElements: true });
    expect(row.props.accessibilityElementsHidden).toBe(true);
    act(() => useLanding.getState().show("s1"));
    const shown = screen.getByTestId("job-card-s1");
    expect(within(shown).getByText("Saved to Expenses")).toBeOnTheScreen();
    expect(within(shown).getByTestId("home-saved-tick")).toBeOnTheScreen();
    act(() => useLanding.getState().clear("s1"));
  });

  it("sets a saved row down only in its own app's list, and lets its card go when the row goes before it bins", () => {
    const saved = (key: string, appSlug: string) =>
      ({
        key,
        kind: "text",
        heard: "teh tarik ringgit two",
        state: "filed",
        createdAt: 0,
        result: {
          capture: { entries: [{ item: "Teh tarik", amount: 2 }] },
          collection: { label: "Expenses", appSlug, fields: [{ key: "item", type: "text" }] },
        },
      }) as unknown as CaptureCard;
    mockCards = [saved("s2", "money"), saved("s3", "todos")];
    show();
    act(() => {
      for (const key of ["s2", "s3"]) {
        useLanding.getState().set(key);
        useLanding.getState().show(key);
      }
    });
    expect(screen.getByTestId("job-card-s2")).toBeOnTheScreen();
    // To-dos' saved capture is never a row in Money's list.
    expect(screen.queryByTestId("job-card-s3", { includeHiddenElements: true })).toBeNull();
    // Home stops drawing the list before the row has binned: its card (hidden while the row stood in for it) goes too.
    screen.unmount();
    expect(useLanding.getState().rows).toEqual({ s3: "shown" });
    act(() => useLanding.getState().clear("s3"));
  });

  it("turns into the listening card after a tap on the mic on an app's page", () => {
    mockPhase = "recording";
    act(() => useDockStore.setState({ phase: "recording", how: "tap", startedAt: Date.now() }));
    show();
    expect(screen.getByTestId("home-listening")).toBeOnTheScreen();
    expect(screen.getByTestId("home-listen-card")).toBeOnTheScreen();
    // The words as they are said: none on the phone yet, so its placeholder.
    expect(within(screen.getByTestId("home-listen-card")).getByText("Start talking")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-today")).toBeNull();
  });

  it("keeps its list while the mic is held (the drawer has it) or the press is not yet a tap", () => {
    mockPhase = "recording";
    act(() => useDockStore.setState({ phase: "recording", how: "hold", startedAt: Date.now() }));
    show();
    expect(screen.queryByTestId("home-listening")).toBeNull();
    expect(screen.getByTestId("home-today")).toBeOnTheScreen();
    act(() => useDockStore.setState({ how: "press" }));
    expect(screen.queryByTestId("home-listening")).toBeNull();
  });

  it("glides to the app a capture is decided for, before it is saved, and not before it is decided", () => {
    const capture: CaptureCard = {
      key: "g1",
      kind: "voice",
      heard: "buy milk",
      state: "thinking",
      stage: "understanding",
      createdAt: Date.now() + 1000,
    };
    // Still understanding: Home stays.
    useHomeStore.setState({ glide: null });
    mockCards = [capture];
    show();
    expect(screen.getByTestId("home-title")).toHaveTextContent("Money");
    expect(useHomeStore.getState().glide).toBeNull();
    screen.unmount();
    // Decided ("Saving to To-dos"): Home comes back to the Shelf under the card (board v92: never the app's page), and
    // the shelf is asked to glide to To-dos' poster, the entry not yet saved.
    mockCards = [{ ...capture, key: "g2", stage: "routed", stageDetail: { app: "To-dos", appSlug: "todos" } }];
    show();
    expect(useHomeStore.getState()).toMatchObject({ appsPage: true, glide: { slug: "todos" } });
    expect(screen.getByTestId("home-wordmark")).toBeOnTheScreen();
  });

  it("lets the floating cards show captures while the Today card is not drawn", async () => {
    show();
    expect(useHomeStore.getState().inline).toBe(true);
    // No apps yet (the starters): no Today card to draw the rows in.
    act(() => client?.setQueryData(qk.apps, { apps: [] }));
    await waitFor(() => expect(useHomeStore.getState().inline).toBe(false));
    expect(screen.queryByTestId("home-today")).toBeNull();
  });

  it("heads Today with the app's name alone while its list is read, never a zero figure", () => {
    seedSummary = false;
    const before = globalThis.fetch;
    globalThis.fetch = jest.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    try {
      show();
      expect(screen.getByTestId("home-today")).toBeOnTheScreen();
      expect(screen.getByText("Entries")).toBeOnTheScreen();
      expect(screen.queryByText(/RM 0\.00/)).toBeNull();
      expect(screen.queryByText("Nothing yet today")).toBeNull();
    } finally {
      globalThis.fetch = before;
    }
  });

  it('says "Nothing yet" only for a table with no entries at all, no zero total over it', () => {
    todayRows = [];
    tableRows = [];
    moneyTotal = 0;
    show();
    expect(screen.getByText("Nothing yet.")).toBeOnTheScreen();
    expect(screen.getByText("Entries")).toBeOnTheScreen();
    expect(screen.queryByText(/RM\s0\.00/)).toBeNull();
    expect(screen.queryByTestId("home-today-more-line")).toBeNull();
  });

  it("lists the newest entries whatever their day, newest first, and nothing under them repeats the count", () => {
    todayRows = [];
    tableRows = [
      {
        id: "y1",
        seq: 18,
        source: "form",
        data: { date: "2026-10-15", item: "Nasi lemak", amount: 5, payment: "cash" },
      },
      {
        id: "y0",
        seq: 17,
        source: "form",
        data: { date: "2026-10-14", item: "Roti canai", amount: 3, payment: "cash" },
      },
      { id: "y9", seq: 16, source: "form", data: { date: "2026-10-13", item: "Kopi", amount: 2, payment: "cash" } },
      { id: "y8", seq: 15, source: "form", data: { date: "2026-10-12", item: "Milo", amount: 2, payment: "cash" } },
    ];
    moneyTotal = 18;
    show();
    const today = screen;
    expect(today.queryByText(/Nothing yet/)).toBeNull();
    // All of them, each saying its day.
    expect(today.getByText("Nasi lemak")).toBeOnTheScreen();
    expect(today.getByText("Milo")).toBeOnTheScreen();
    // Worded against the server's day, as the rest of Home is.
    expect(today.getByText("Cash · Yesterday")).toBeOnTheScreen();
    expect(today.getByText(/^Cash · \w+, 14 Oct$/)).toBeOnTheScreen();
    // The head's "18 ›" is the count: no "↓ N more" line repeats it.
    expect(within(today.getByTestId("home-today-all")).getByText("18")).toBeOnTheScreen();
    expect(today.queryByText(/more$/)).toBeNull();
  });

  it("opens a row's entry in the record sheet", () => {
    tableRows = [];
    show();
    act(() => {
      fireEvent(screen.getByRole("button", { name: /^Teh tarik/ }), "accessibilityAction", {
        nativeEvent: { actionName: "activate" },
      });
    });
    expect(mockPush).toHaveBeenCalledWith("/record/r1?app=money&table=expenses");
  });

  it("says when today's entries did not load, instead of showing an empty day", async () => {
    seedSummary = false;
    const fetchMock = jest.fn(() => Promise.reject(new TypeError("offline")));
    const before = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    try {
      show();
      await waitFor(() => expect(screen.getByText("Money did not load.")).toBeOnTheScreen());
      expect(screen.queryByText("Nothing yet today")).toBeNull();
      expect(screen.getByRole("button", { name: "Try Again" })).toBeOnTheScreen();
    } finally {
      globalThis.fetch = before;
    }
  });

  it("says when the glance cards did not load, instead of pulsing forever", async () => {
    moneyGlance = true;
    const fetchMock = jest.fn(() => Promise.reject(new TypeError("offline")));
    const before = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    try {
      show();
      await waitFor(() => expect(screen.getByTestId("home-glance-error")).toBeOnTheScreen());
      expect(screen.getByText("These cards did not load")).toBeOnTheScreen();
      fetchMock.mockClear();
      fireEvent(
        within(screen.getByTestId("home-glance-error")).getByRole("button", { name: "Try Again" }),
        "accessibilityAction",
        { nativeEvent: { actionName: "activate" } },
      );
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    } finally {
      globalThis.fetch = before;
    }
  });
});

describe("Home's rows paged and its to-dos checked off", () => {
  type Call = { url: string; method: string; body: unknown };
  let calls: Call[] = [];
  let before: typeof fetch;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  /** What a read the test does not answer gets: what was seeded for it (a refetch after a change changes nothing). */
  const keyOf = (url: string): readonly unknown[] | null => {
    const path = new URL(url).pathname;
    if (path === "/api/apps") return qk.apps;
    const app = /^\/api\/apps\/([\w-]+)(\/data)?$/.exec(path);
    if (app) return app[2] ? qk.appData(app[1], []) : qk.app(app[1]);
    const summary = /^\/api\/collections\/([\w-]+)\/summary$/.exec(path);
    return summary ? qk.collectionSummary(summary[1]) : null;
  };
  const seeded = (url: string) => {
    // A table's page nobody answered: empty, the end.
    if (/\/api\/collections\/[\w-]+\/rows|\/upcoming/.test(url)) return { rows: [], nextCursor: null };
    const key = keyOf(url);
    return key ? client?.getQueryCache().find({ queryKey: key, exact: true })?.state.data : undefined;
  };
  /** Answers by path (else as seeded); every request is kept in `calls`. */
  function serve(answer: (url: string, method: string) => unknown) {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      // An answer may be a promise: one the test settles itself, or one that never settles (a read still on its way).
      const given = await answer(url, method);
      if (given instanceof Response) return given;
      return json(given ?? seeded(url) ?? {});
    }) as unknown as typeof fetch;
  }
  beforeEach(() => {
    calls = [];
    before = globalThis.fetch;
  });
  afterEach(() => {
    globalThis.fetch = before;
  });

  const openTodos = () => act(() => useHomeStore.getState().select("todos"));
  it("goes on past today's entries into the table's pages, each older row saying its day", async () => {
    show();
    serve((url) =>
      url.includes("/api/collections/c-exp/rows")
        ? {
            rows: [
              // Already listed as today's: not listed twice.
              {
                id: "r1",
                seq: 19,
                source: "form",
                data: { date: TODAY, item: "Teh tarik", amount: 2, payment: "cash" },
              },
              {
                id: "r0",
                seq: 18,
                source: "form",
                data: { date: "2026-10-14", item: "Nasi lemak", amount: 5, payment: "cash" },
              },
            ],
            nextCursor: null,
          }
        : undefined,
    );
    // The table's first page is read too: its newest entries show whatever their day.
    expect(await screen.findByText("Nasi lemak")).toBeOnTheScreen();
    expect(calls.filter((c) => c.url.includes("/rows"))).toHaveLength(1);
    expect(screen.getAllByText("Teh tarik")).toHaveLength(1);
    expect(screen.getByText(/^Cash · \w+, 14 Oct$/)).toBeOnTheScreen();
  });

  it("lists a to-do table's open tasks past its card's own, in the card's order", async () => {
    show();
    serve((url) =>
      url.includes("/api/components/next/upcoming")
        ? {
            rows: [
              { id: "t2", title: "Pay TNB", date: "2026-10-18", time: null, status: "todo", overdue: false, total: 3 },
            ],
            nextCursor: null,
          }
        : undefined,
    );
    openTodos();
    expect(await screen.findByText("Pay TNB")).toBeOnTheScreen();
    // Paged from the start, keyed by the card alone (the card's own rows are dropped by id).
    expect(calls.find((c) => c.url.includes("/upcoming"))?.url).toMatch(/\/api\/components\/next\/upcoming$/);
  });

  /** An Upcoming row as the card's read and its pages return it. */
  const task = (id: string, title: string, date: string, total: number) => ({
    id,
    title,
    date,
    time: null,
    status: "todo",
    overdue: false,
    total,
  });
  const card = (rows: ReturnType<typeof task>[]) => ({
    components: { next: { ok: true, data: rows } },
    today: TODAY,
    filters: [],
  });
  const check = (name: string) =>
    act(async () => {
      fireEvent(screen.getByRole("button", { name }), "accessibilityAction", {
        nativeEvent: { actionName: "activate" },
      });
    });
  /**
   * Holds every Reanimated timing (a check's ring, a row's rest and fade): each ends only when the test runs the end it
   * pushed. `ends` in the order they started.
   */
  const holdTimings = () => {
    const R = jest.requireMock<typeof import("react-native-reanimated")>("react-native-reanimated");
    const ends: (() => void)[] = [];
    const spy = jest.spyOn(R, "withTiming").mockImplementation(((
      to: number,
      _c: unknown,
      done?: (f: boolean) => void,
    ) => {
      if (done) ends.push(() => done(true));
      return to;
    }) as typeof R.withTiming);
    const finish = () =>
      act(async () => {
        for (const end of ends.splice(0)) end();
      });
    return { ends, finish, restore: () => spy.mockRestore() };
  };

  it("keeps the loaded pages when a row of the card's own is checked off (its last row changes)", async () => {
    show();
    let checked = false;
    let paged = 0;
    const later: ((r: Response) => void)[] = [];
    serve((url, method) => {
      if (method === "PATCH") {
        checked = true;
        return { ok: true, id: "t1" };
      }
      // The card read again after the check: t1 is done, so its last row is t2 now.
      if (url.includes("/api/apps/todos/data") && checked) return card([task("t2", "Pay TNB", "2026-10-18", 2)]);
      if (url.includes("/upcoming")) {
        paged += 1;
        // The first page; any read after it is still on its way while the test looks.
        if (paged > 1) return new Promise<Response>((resolve) => later.push(resolve));
        return {
          rows: [
            task("t1", "Renew road tax", "2026-10-17", 3),
            task("t2", "Pay TNB", "2026-10-18", 3),
            task("t3", "Book dentist", "2026-10-20", 3),
          ],
          nextCursor: null,
        };
      }
      return undefined;
    });
    openTodos();
    expect(await screen.findByText("Book dentist")).toBeOnTheScreen();
    await check("Mark Renew road tax Done");
    await waitFor(() =>
      expect(within(screen.getByTestId("home-today-row-t2")).getAllByText("Pay TNB")).toHaveLength(1),
    );
    // The page already loaded stays: never emptied while the card's last row moved from t1 to t2.
    expect(screen.getByText("Book dentist")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-today-row-t1")).toBeNull();
    await act(async () => {
      for (const resolve of later) resolve(json({ rows: [], nextCursor: null }));
    });
  });

  it("a to-do widget's row checked on the band rests checked and fades out in place, while the sheet's card counts it at once", async () => {
    widgetTodos = true;
    show();
    serve((_url, method) => (method === "PATCH" ? { ok: true, id: "t1" } : undefined));
    // The check's ring and the row's leave animation, held: each ends only when the test lets it.
    const timing = holdTimings();
    openTodos();
    const card = () =>
      client!.getQueryData<{ components: { today: { data: { items: { id: string; done: boolean }[] } } } }>(
        qk.appData("todos", []),
      )!.components.today.data;
    expect(await screen.findByTestId("home-today-row-t1")).toBeOnTheScreen();
    await check("Mark Renew road tax Done");
    // The ring runs: the title reads done, the check is still open, nothing is saved and the sheet's card is unchanged.
    expect(within(screen.getByTestId("home-today-row-t1")).getByTestId("task-ring")).toBeOnTheScreen();
    expect(within(screen.getByTestId("home-today-row-t1")).getByTestId("task-check-off")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Marking Done, tap to cancel" })).toBeOnTheScreen();
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    expect(within(screen.getByTestId("home-sheet")).getByTestId("stat-value")).toHaveTextContent("2 left");
    // The ring closes: the change is made. The cached item reads done at once (the sheet's card has one fewer left)...
    await timing.finish();
    expect(card().items.find((i) => i.id === "t1")?.done).toBe(true);
    expect(within(screen.getByTestId("home-sheet")).getByTestId("stat-value")).toHaveTextContent("1 left");
    // ...while the band's row stays, in place, with its check filled, until it has faded.
    const row = screen.getByTestId("home-today-row-t1");
    expect(within(row).getByTestId("task-check-on")).toBeOnTheScreen();
    const rows = () => screen.queryAllByTestId(/^home-today-row-/).map((r) => r.props.testID);
    expect(rows()).toEqual(["home-today-row-t1", "home-today-row-t2"]);
    // The fade ends: it leaves the list. No popup offers it back at any point.
    await timing.finish();
    await waitFor(() => expect(screen.queryByTestId("home-today-row-t1")).toBeNull());
    expect(rows()).toEqual(["home-today-row-t2"]);
    expect(screen.queryByText("Undo")).toBeNull();
    expect(screen.queryByText("Renew road tax marked Done")).toBeNull();
    timing.restore();
  });

  it("takes a tick back with a second tap while its ring runs: nothing is saved and the row stays open", async () => {
    widgetTodos = true;
    show();
    serve((_url, method) => (method === "PATCH" ? { ok: true, id: "t1" } : undefined));
    const timing = holdTimings();
    openTodos();
    expect(await screen.findByTestId("home-today-row-t1")).toBeOnTheScreen();
    await check("Mark Renew road tax Done");
    await check("Marking Done, tap to cancel");
    // The cancelled ring closing late confirms nothing.
    await timing.finish();
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    const row = screen.getByTestId("home-today-row-t1");
    expect(within(row).getByTestId("task-check-off")).toBeOnTheScreen();
    expect(within(row).queryByTestId("task-ring")).toBeNull();
    expect(screen.getByRole("button", { name: "Mark Renew road tax Done" })).toBeOnTheScreen();
    expect(within(screen.getByTestId("home-sheet")).getByTestId("stat-value")).toHaveTextContent("2 left");
    timing.restore();
  });

  it("a checked row fades in place though the refetch without it lands mid-fade, then leaves, and a later reopen shows it open", async () => {
    widgetTodos = true;
    show();
    let reopened = false;
    const overview = (items: unknown[]) => ({
      components: { today: { ok: true, data: { kind: "open_items", items, total: items.length, any: true } } },
      today: TODAY,
      filters: [],
    });
    serve((url, method) => {
      if (method === "PATCH") return { ok: true, id: "t1" };
      // An open_items read sends no done rows: after the check t1 is not in it at all, until it is opened again.
      if (url.includes("/apps/todos/data"))
        return reopened
          ? overview([openTask("t1", "Renew road tax", "2026-10-17"), openTask("t2", "Pay TNB", "2026-10-18")])
          : overview([openTask("t2", "Pay TNB", "2026-10-18")]);
      return undefined;
    });
    const timing = holdTimings();
    const { ends } = timing;
    openTodos();
    expect(await screen.findByTestId("home-today-row-t1")).toBeOnTheScreen();
    await check("Mark Renew road tax Done");
    // Its ring closes: the change is made, and the row starts on its way out.
    await timing.finish();
    const rows = () => screen.queryAllByTestId(/^home-today-row-/).map((r) => r.props.testID);
    // The PATCH settles and the Overview is read again without t1, while the fade is still running.
    await waitFor(() => expect(calls.filter((c) => c.url.includes("/apps/todos/data")).length).toBeGreaterThan(0));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    // Still there, in place, checked: drawn from its snapshot.
    expect(rows().sort()).toEqual(["home-today-row-t1", "home-today-row-t2"]);
    expect(within(screen.getByTestId("home-today-row-t1")).getByTestId("task-check-on")).toBeOnTheScreen();
    // The fade ends: it leaves.
    await act(async () => {
      for (const end of ends.splice(0)) end();
    });
    await waitFor(() => expect(rows()).toEqual(["home-today-row-t2"]));
    // Opened again elsewhere: the band lists it open and unchecked, and nothing fades it away.
    reopened = true;
    await act(async () => {
      await client!.invalidateQueries({ queryKey: qk.appData("todos", []) });
    });
    await waitFor(() => expect(rows()).toContain("home-today-row-t1"));
    expect(within(screen.getByTestId("home-today-row-t1")).getByTestId("task-check-off")).toBeOnTheScreen();
    await act(async () => {
      for (const end of ends.splice(0)) end();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(rows().sort()).toEqual(["home-today-row-t1", "home-today-row-t2"]);
    expect(within(screen.getByTestId("home-today-row-t1")).getByTestId("task-check-off")).toBeOnTheScreen();
    timing.restore();
  });

  it("a row unmounted mid-fade is no longer leaving: opened again later, the band shows it open", async () => {
    widgetTodos = true;
    show();
    let reopened = false;
    const overview = (items: unknown[]) => ({
      components: { today: { ok: true, data: { kind: "open_items", items, total: items.length, any: true } } },
      today: TODAY,
      filters: [],
    });
    serve((url, method) => {
      if (method === "PATCH") return { ok: true, id: "t1" };
      if (url.includes("/apps/todos/data"))
        return reopened
          ? overview([openTask("t1", "Renew road tax", "2026-10-17"), openTask("t2", "Pay TNB", "2026-10-18")])
          : overview([openTask("t2", "Pay TNB", "2026-10-18")]);
      return undefined;
    });
    // The fade never ends on its own here (the ring is let close).
    const timing = holdTimings();
    openTodos();
    expect(await screen.findByTestId("home-today-row-t1")).toBeOnTheScreen();
    await check("Mark Renew road tax Done");
    await timing.finish();
    // Away to Money mid-fade (the to-do band and its row unmount), the to-do opened again elsewhere, then back.
    act(() => useHomeStore.getState().select("money"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    reopened = true;
    await act(async () => {
      await client!.invalidateQueries({ queryKey: qk.appData("todos", []) });
    });
    openTodos();
    const row = await screen.findByTestId("home-today-row-t1");
    expect(within(row).getByTestId("task-check-off")).toBeOnTheScreen();
    timing.restore();
  });

  it("checks an older app's to-do off with the card's own done value once its ring closes, never before", async () => {
    show();
    serve((_url, method) => (method === "PATCH" ? { ok: true, id: "t1" } : undefined));
    const timing = holdTimings();
    openTodos();
    // Named with the done choice's own label.
    await check("Mark Renew road tax Done");
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    expect(screen.getByTestId("home-today-row-t1")).toBeOnTheScreen();
    // The ring closes: the status is written, and the row goes once its fade ends.
    await timing.finish();
    const patch = calls.find((c) => c.method === "PATCH");
    expect(patch?.url).toMatch(/\/api\/records\/t1$/);
    // A tick, never counted as a correction of what a capture saved.
    expect(patch?.body).toEqual({ data: { status: "done" }, intent: "tick" });
    await timing.finish();
    await waitFor(() => expect(screen.queryByTestId("home-today-row-t1")).toBeNull());
    expect(screen.queryByText("Undo")).toBeNull();
    timing.restore();
  });

  it("takes an older app's tick back during its ring: no PATCH", async () => {
    show();
    serve((_url, method) => (method === "PATCH" ? { ok: true, id: "t1" } : undefined));
    const timing = holdTimings();
    openTodos();
    await check("Mark Renew road tax Done");
    await check("Marking Done, tap to cancel");
    await timing.finish();
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    expect(within(screen.getByTestId("home-today-row-t1")).getByTestId("task-check-off")).toBeOnTheScreen();
    timing.restore();
  });

  it("brings a checked to-do back when the server refuses it", async () => {
    show();
    serve((_url, method) => (method === "PATCH" ? json({ ok: false, errors: ["No."] }, 400) : undefined));
    openTodos();
    await act(async () => {
      fireEvent(screen.getByRole("button", { name: "Mark Renew road tax Done" }), "accessibilityAction", {
        nativeEvent: { actionName: "activate" },
      });
    });
    await waitFor(() => expect(screen.getByText("Couldn't mark it Done. Try again.")).toBeOnTheScreen());
    // Back, open and tickable again: the quiet toast, no popup.
    expect(within(screen.getByTestId("home-today-row-t1")).getByText("Renew road tax")).toBeOnTheScreen();
    expect(within(screen.getByTestId("home-today-row-t1")).getByTestId("task-check-off")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Mark Renew road tax Done" })).toBeOnTheScreen();
    expect(screen.queryByText("Renew road tax marked Done")).toBeNull();
    expect(screen.queryByText("Undo")).toBeNull();
  });
});

describe("To-do's Recently added", () => {
  const list = (key: string, label: string) => ({
    ...expenses,
    id: `c-${key}`,
    appId: "app-todo",
    key,
    label,
    fields: [field("what", "text", 0), field("date", "date", 1), field("time", "text", 2), field("done", "boolean", 3)],
  });
  const work = list("work", "Work");
  const personal = list("personal", "Personal");
  const row = (id: string, data: Record<string, unknown>, createdAt: string) => ({
    id,
    seq: 1,
    source: "form",
    data,
    createdAt,
  });
  const newest = (id: string) => [...qk.collectionRows(id), { order: "added" }];
  /** The week's page and its day picked, without a place on Home here, so nothing reads its data. */
  const week = comp("week", "blocks", {
    key: "week",
    state: {
      wk: { type: "period", default: "current" },
      day: { type: "date", default: null },
      dayOpen: { type: "bool", default: true },
    },
  });

  function showTodo({ personalRows = true } = {}) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    qc.setQueryData(qk.apps, { apps: [{ ...app("todo", "To-do", "check"), collections: [work, personal] }] });
    qc.setQueryData(qk.app("todo"), {
      app: {
        ...app("todo", "To-do", "check"),
        config: {
          layout: {
            lists: ["work", "personal"],
            home: { recent: { heading: "Recently added", title: "what", due: "date", time: "time", done: "done" } },
          },
        },
      },
      collections: [work, personal],
      components: [week],
      theme: { name: null, chart: [], tokens: {} },
      views: ["overview", "data"],
      today: TODAY,
    });
    qc.setQueryData(qk.collectionSummary("c-work"), { total: 2, pending: [], today: { rows: [], sum: null } });
    qc.setQueryData(newest("c-work"), {
      pages: [
        {
          rows: [
            row("w1", { what: "Plan the week", date: TODAY, time: "21:00" }, "2026-10-16T01:50:00.000Z"),
            row("w2", { what: "Standup", date: "2026-10-17", done: true }, "2026-10-15T01:00:00.000Z"),
          ],
          nextCursor: null,
        },
      ],
      pageParams: [null],
    });
    if (personalRows)
      qc.setQueryData(newest("c-personal"), {
        pages: [{ rows: [row("p1", { what: "Call Mum" }, "2026-10-16T01:30:00.000Z")], nextCursor: null }],
        pageParams: [null],
      });
    client = qc;
    return render(<HomeScreen />, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <SafeAreaProvider initialMetrics={metrics}>
          <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        </SafeAreaProvider>
      ),
    });
  }

  it("on the Shelf, shows six more each time its scroll comes to the end, not again while it stays there", async () => {
    useHomeStore.setState({ appsPage: true });
    showTodo({ personalRows: false });
    // Fourteen to-dos in Work, newest first.
    const many = Array.from({ length: 14 }, (_, i) =>
      row(
        `w${i + 1}`,
        { what: `To-do ${i + 1}` },
        new Date(Date.parse("2026-10-16T01:50:00.000Z") - i * 60_000).toISOString(),
      ),
    );
    act(() => {
      // The Shelf reads what each app lists from the apps' own config.
      client?.setQueryData(qk.apps, {
        apps: [
          {
            ...app("todo", "To-do", "check"),
            config: { layout: { lists: ["work", "personal"], home: { recent: { title: "what", due: "date" } } } },
            collections: [work, personal],
          },
        ],
      });
      client?.setQueryData(newest("c-work"), { pages: [{ rows: many, nextCursor: null }], pageParams: [null] });
      client?.setQueryData(newest("c-personal"), { pages: [{ rows: [], nextCursor: null }], pageParams: [null] });
    });
    const shown = () => screen.queryAllByTestId(/^home-recent-w\d+$/).length;
    const scrollTo = (y: number) =>
      fireEvent.scroll(screen.getByTestId("home-shelf-page"), {
        nativeEvent: { contentOffset: { y }, contentSize: { height: 1600 }, layoutMeasurement: { height: 852 } },
      });
    await waitFor(() => expect(shown()).toBe(6));
    expect(screen.getByTestId("home-recent-more")).toBeOnTheScreen();
    // Short of the end by more than the slack: nothing more.
    scrollTo(1600 - 852 - SHELF_END_SLACK - 1);
    expect(shown()).toBe(6);
    // Within the slack of the end: six more.
    scrollTo(1600 - 852 - SHELF_END_SLACK);
    expect(shown()).toBe(12);
    // Still at the end (the bounce, a second event): no more.
    scrollTo(1600 - 852);
    expect(shown()).toBe(12);
    // Away and back: the rest.
    scrollTo(200);
    expect(shown()).toBe(12);
    scrollTo(1600 - 852);
    expect(shown()).toBe(14);
    expect(screen.queryByTestId("home-recent-more")).toBeNull();
  });

  it("lists both lists newest added first: each title, how long ago, and when it's due with its time", () => {
    showTodo();
    expect(screen.getByText("Recently added")).toBeOnTheScreen();
    expect(screen.queryByText("Entries")).toBeNull();
    const rows = screen.getAllByTestId(/^home-recent-/);
    expect(rows.map((r) => r.props.accessibilityLabel)).toEqual([
      "Plan the week, added 10 min ago, Due today at 9 pm",
      "Call Mum, added 30 min ago",
      "Standup, done, added Yesterday, 9:00 am, Due tomorrow",
    ]);
  });

  it("reopens Home's week on this week with today picked, whatever was picked when it was last in view", () => {
    const store = treeStore("todo");
    store.getState().setValue("home:week:wk", "2026-10-26");
    store.getState().setValue("home:week:day", "2026-10-28");
    store.getState().setValue("week:wk", "2026-11-02");
    showTodo();
    expect(store.getState().values["home:week:wk"]).toBeUndefined();
    expect(store.getState().values["home:week:day"]).toBeUndefined();
    // The app page's own pages are its to reset, as it opens.
    expect(store.getState().values["week:wk"]).toBe("2026-11-02");
  });

  it("says when a list did not load, with Try Again", async () => {
    const fetchMock = jest.fn(() => Promise.reject(new TypeError("offline")));
    const before = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    try {
      showTodo({ personalRows: false });
      await waitFor(() => expect(screen.getByText("To-do did not load.")).toBeOnTheScreen());
      expect(screen.getByRole("button", { name: "Try Again" })).toBeOnTheScreen();
      expect(screen.queryByText("Nothing added yet")).toBeNull();
    } finally {
      globalThis.fetch = before;
    }
  });
});
