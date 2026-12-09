// Notifications as reminders (app/(tabs)/notifications/index.tsx, features/notifications/Timeline.tsx; the board's v88):
// Today holds Home's reminders card for card, each to-do under its own date; Coming up the next two weeks' open to-dos
// and commitments; cards swipe left to one Done, taken back on the undo ring; Pick a day goes to Coming up and that day; Home's line
// lands on Today; a link to an entry opens its capture over the screen; the list fades into the page at the bar.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import type { ReactNode } from "react";
import { Animated, ScrollView, StyleSheet, Text } from "react-native";
import * as Reanimated from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { aina } from "@storelah/shared/templates/expenses-sample";
import type { TodayValues } from "@storelah/shared/money/values";
import { appConfigOf } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC, TODO_NOTIFY } from "@storelah/shared/templates/todo";
import { moneyItems, upNextItems, type UpNextItem, type UpNextLine } from "@storelah/shared/notify/up-next";

import NotificationsScreen from "../../app/(tabs)/notifications/index";
import { heldLine, heldShift, HeldUnderBar } from "@/features/notifications/HeldUnderBar";
import { gridPath, TitleGrid, TITLE_GRID } from "@/features/notifications/TitleGrid";
import { DOCK_HEIGHT } from "@/features/shell/FloatingTabBar";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { UndoRing, useUndo } from "@/features/shell/UndoRing";
import { qk } from "@/lib/api/queries/keys";
import { LINKS } from "@/lib/links";
import { useNotificationsDay } from "@/store/notifications-day";
import { useUpNextHidden } from "@/store/up-next";
import { setAppearance } from "@/ui/appearance";
import { COLORS, SHELF_LIGHT, THEME, TIMELINE_FOCUS, TIMELINE_RAIL } from "@/ui/tokens";

const mockPush = jest.fn();
let mockParams: { entry?: string } = {};
// What runs as the screen comes into focus: a test calls them to bring it in front again.
const mockFocus = new Set<() => unknown>();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, navigate: jest.fn() }),
  useFocusEffect: (effect: () => unknown) => mockFocus.add(effect),
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/notifications",
}));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: "ready", error: undefined, me: undefined, refetch: jest.fn() }),
}));
// Home's reminders, as Home's line counts them: the test sets them (useUpNext's own read is Home's tests').
let mockItems: UpNextItem[] | null = [];
jest.mock("@/features/home/up-next", () => ({
  ...jest.requireActual("@/features/home/up-next"),
  useUpNext: () => mockItems,
}));

// Sunday 15 November 2026, as the board has it.
const TODAY = "2026-11-15";
const line = (id: string, over: Partial<UpNextLine> = {}): UpNextLine => ({
  id: `app-todo:today:${id}`,
  appSlug: "todo",
  appName: "To-do",
  kind: "today",
  when: "8 pm",
  late: false,
  subject: id,
  detail: "Work",
  recordId: id,
  collectionId: "c-work",
  doneField: "done",
  ...over,
});
const OVERDUE = line("fix-login", { id: "app-todo:overdue:fix-login", kind: "overdue", when: "13 Nov", late: true });
const PLAN = moneyItems({
  appSlug: "finance",
  appName: "Expenses",
  now: { limit: 1_500, spentToday: 0, onTrack: false, overPlan: 10_800 } as TodayValues,
});
const ITEMS = () => upNextItems([OVERDUE, line("pricing-deck"), line("groceries", { when: "Today" })]).concat(PLAN);

type Row = { id: string; data: Record<string, unknown> };
const todoRow = (id: string, date: string, time: string | null = null, notes = ""): Row => ({
  id,
  data: { what: id, date, time, done: false, notes },
});
let workRows: Row[] = [];

const field = (key: string, type: string) => ({
  id: key,
  key,
  label: key,
  type,
  options: {},
  required: false,
  position: 0,
});
const col = (id: string, key: string, label: string, notes = true) => ({
  id,
  appId: "a",
  key,
  label,
  description: "",
  dateFieldKey: "date",
  position: 0,
  createdAt: "2026-11-01T00:00:00Z",
  fields: [
    field("what", "text"),
    field("date", "date"),
    field("time", "text"),
    field("done", "boolean"),
    ...(notes ? [field("notes", "text")] : []),
  ],
});
const APPS = [
  {
    id: "a-exp",
    slug: "finance",
    name: "Expenses",
    description: "",
    color: null,
    themed: true,
    icon: null,
    iconColor: null,
    templateSlug: "personal-finance",
    config: { engine: { kind: "pay_month_money" } },
    createdAt: "2026-11-01T00:00:00Z",
    collections: [col("c-exp", "expenses", "Spending", false)],
  },
  {
    id: "a-todo",
    slug: "todo",
    name: "To-do",
    description: "",
    color: null,
    themed: true,
    icon: null,
    iconColor: null,
    templateSlug: "todo",
    config: { notify: TODO_NOTIFY },
    createdAt: "2026-11-01T00:00:00Z",
    collections: [col("c-work", "work", "Work"), col("c-personal", "personal", "Personal")],
  },
];
/** To-do's bundle: GET /api/apps/todo, which a to-do's preview draws from. */
const TODO_BUNDLE = {
  app: { slug: "todo", name: "To-do", config: appConfigOf(TO_DO_SPEC), templateSlug: "todo" },
  today: TODAY,
  components: [],
  collections: TO_DO_SPEC.collections.map((c) => ({
    id: `col-${c.key}`,
    key: c.key,
    label: c.label,
    writePolicy: "open",
    signedFieldKey: null,
    dateFieldKey: "date",
    fields: c.fields,
  })),
};
const FACTS = {
  ...aina(),
  commitments: [{ id: "netflix", what: "Netflix", amount: 5_500, day: 20, from: "2026-01-01", until: null }],
};

let mockFacts = FACTS;
let client: QueryClient;
let calls: { url: string; method: string; body: unknown }[] = [];
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const METRICS = { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 59, bottom: 34, left: 0, right: 0 } };

function show({ home = true, apps = APPS }: { home?: boolean; apps?: typeof APPS } = {}) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  client.setQueryData(qk.apps, { apps });
  if (home) client.setQueryData(qk.homeNow, { day: TODAY, entries: [], cards: [] });
  client.setQueryData(qk.money("finance"), { facts: mockFacts });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SafeAreaProvider initialMetrics={METRICS}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </SafeAreaProvider>
  );
  // The undo ring is the dock's layer's (app/(tabs)/_layout.tsx), drawn over the screen.
  return render(
    <>
      <NotificationsScreen />
      <UndoRing />
    </>,
    { wrapper },
  );
}

beforeEach(() => {
  mockPush.mockClear();
  mockParams = {};
  mockItems = ITEMS();
  mockFacts = FACTS;
  workRows = [
    todoRow("fix-login", "2026-11-13", null, "Crashes on Android 14 when signing in with Google"),
    todoRow("groceries", TODAY),
    todoRow("pricing-deck", TODAY, "20:00"),
    todoRow("standup", "2026-11-16", "10:00"),
    todoRow("parcel", "2026-11-16"),
    todoRow("dentist", "2026-11-19", "15:00", "Bring the referral"),
  ];
  calls = [];
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = decodeURIComponent(String(input));
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (method === "PATCH") return json({ ok: true });
    if (url.includes("/c-work/rows")) return json({ rows: workRows, nextCursor: null });
    if (url.includes("/rows")) return json({ rows: [], nextCursor: null });
    if (url.includes("/api/home/now")) return json(client.getQueryData(qk.homeNow) ?? {}, 500);
    if (url.includes("/money")) return json({ facts: mockFacts });
    if (/\/api\/apps$/.test(url)) return json({ apps: APPS });
    return json({});
  }) as unknown as typeof fetch;
  useUpNextHidden.setState({ hidden: {}, off: {} });
  useFlowToast.getState().clear();
  useUndo.setState({ offer: null, told: false });
  useNotificationsDay.setState({ picked: null, seq: 0, todaySeq: 0, days: [], today: "" });
});
afterEach(() => {
  client?.clear();
  jest.restoreAllMocks();
});

const card = (key: string) => screen.getByTestId(`reminder-card-${key}`);
/** To-do's bundle served, so its add drawer can open. */
const cards = () => screen.queryAllByTestId(/^reminder-card-/);
const tab = (value: "today" | "up") => screen.getByTestId(`segment-${value}`);

describe("Today", () => {
  it("holds Home's reminders card for card, each to-do under its own date, the rest under today in the focus", async () => {
    show();
    await waitFor(() => expect(cards()).toHaveLength(mockItems?.length ?? -1));
    expect(screen.getByTestId("notifications-screen")).toBeOnTheScreen();
    expect(within(screen.getByTestId("notifications-tabs")).queryByText("Past")).toBeNull();
    expect(tab("today")).toBeSelected();
    // The overdue to-do under Friday 13, before today's date.
    const fri = screen.getByTestId("notifications-day-2026-11-13");
    expect(within(fri).getByText("Fri", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(within(fri).getByTestId("reminder-card-todo:fix-login")).toBeOnTheScreen();
    expect(within(fri).getByText("Crashes on Android 14 when signing in with Google")).toBeOnTheScreen();
    expect(screen.getByTestId("reminder-right-todo:fix-login")).toHaveTextContent("Overdue");
    expect(screen.getByTestId("reminder-right-todo:fix-login")).toHaveStyle({ color: SHELF_LIGHT.lateInk });
    // Today's date: Over plan first (a status), then 8 pm, then the untimed one; its date the one in focus.
    const sun = screen.getByTestId("notifications-day-2026-11-15");
    expect(
      within(sun)
        .getAllByTestId(/^reminder-card-/)
        .map((c) => c.props.testID),
    ).toEqual(["reminder-card-finance:plan", "reminder-card-todo:pricing-deck", "reminder-card-todo:groceries"]);
    expect(screen.getByTestId("reminder-right-finance:plan")).toHaveTextContent("RM 108");
    expect(screen.getByTestId("reminder-right-todo:pricing-deck")).toHaveTextContent("8 pm");
    expect(within(sun).getByTestId("notifications-focus", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getAllByTestId("notifications-focus", { includeHiddenElements: true })).toHaveLength(1);
    // Never the word Today in the list, and each card says its app, day, right end, title and note.
    expect(card("todo:fix-login").props.accessibilityLabel).toBe(
      "To-do, Fri 13 Nov, Overdue, fix-login, Crashes on Android 14 when signing in with Google",
    );
    expect(card("finance:plan").props.accessibilityLabel).toBe("Expenses, Sun 15 Nov, RM 108, Over plan so far");
  });

  it("draws each date on the rail as the board's v112 does: weekday over number, today in focus on a white tile", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    const hidden = { includeHiddenElements: true };
    // Round 81: the rail 44 wide, 14 to the cards; a date 6 by 8 in, its tile's corners 10.
    expect(StyleSheet.flatten(screen.getByTestId("notifications-rail-2026-11-13", hidden).props.style)).toMatchObject({
      width: 44,
      marginRight: 14,
      alignSelf: "stretch",
      alignItems: "center",
    });
    const fri = screen.getByTestId("notifications-date-2026-11-13", hidden);
    expect(StyleSheet.flatten(fri.props.style)).toMatchObject({
      paddingVertical: 6,
      paddingHorizontal: 8,
      borderRadius: 10,
      alignItems: "flex-start",
    });
    expect(StyleSheet.flatten(fri.props.style).backgroundColor).toBeUndefined();
    // The weekday Medium 13/16 in the third ink, title case; the number Bold 20/24, -0.3 apart, in the ink.
    expect(within(fri).getByText("Fri", hidden)).toHaveStyle({
      fontFamily: "Geist-Medium",
      fontSize: 13,
      lineHeight: 16,
      color: SHELF_LIGHT.ink3,
    });
    expect(within(fri).getByText("13", hidden)).toHaveStyle({
      fontFamily: "Geist-Bold",
      fontSize: 20,
      lineHeight: 24,
      letterSpacing: -0.3,
      color: SHELF_LIGHT.ink,
    });
    // Round 87 (after Apple Calendar's icon): today, in focus, on a white tile with round 70's soft shadow, its weekday
    // red and Semibold over its number in the ink. No circle, no blue.
    const sun = screen.getByTestId("notifications-focus", hidden);
    expect(sun).toHaveStyle({
      backgroundColor: "#ffffff",
      boxShadow: "0 1px 2px rgba(17, 17, 26, 0.08), 0 2px 8px rgba(17, 17, 26, 0.1)",
      borderRadius: 10,
    });
    expect(within(sun).getByText("Sun", hidden)).toHaveStyle({
      color: "#dc2626",
      fontFamily: "Geist-SemiBold",
      fontSize: 13,
      lineHeight: 16,
    });
    expect(within(sun).getByText("15", hidden)).toHaveStyle({ color: "#0a0a0a", fontFamily: "Geist-Bold" });
  });

  it("runs a 1 pt line from 8 under a date to 8 over the next, and ends it on a 5 pt dot where it stops", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    const hidden = { includeHiddenElements: true };
    // Friday has a date after it: its line runs on through the 24 gap to 8 over Sunday's tile, with no dot.
    expect(StyleSheet.flatten(screen.getByTestId("notifications-line-2026-11-13", hidden).props.style)).toMatchObject({
      flex: 1,
      width: 1,
      marginTop: 8,
      marginBottom: -16,
      backgroundColor: COLORS.line,
    });
    expect(screen.queryByTestId("notifications-end-2026-11-13", hidden)).toBeNull();
    // Sunday is the last date: its line stops at the group's foot on the dot, centred on the line (round 83).
    const last = StyleSheet.flatten(screen.getByTestId("notifications-line-2026-11-15", hidden).props.style);
    expect(last.marginBottom).toBeUndefined();
    expect(StyleSheet.flatten(screen.getByTestId("notifications-end-2026-11-15", hidden).props.style)).toMatchObject({
      position: "absolute",
      bottom: -2.5,
      left: 19.5,
      width: 5,
      height: 5,
      borderRadius: 2.5,
      backgroundColor: COLORS.lineStrong,
    });
    // The page's own line tokens: the line, and the strong line for the dot.
    expect(TIMELINE_RAIL.light).toEqual({ line: "line", end: "lineStrong" });
    // A date with nothing on it (a picked empty day) draws neither.
    await act(async () => useNotificationsDay.getState().pick("2026-11-22"));
    await screen.findByTestId("notifications-day-2026-11-22");
    expect(screen.queryByTestId("notifications-line-2026-11-22", hidden)).toBeNull();
    expect(screen.queryByTestId("notifications-end-2026-11-22", hidden)).toBeNull();
    // The date before it runs on to it, as to any date.
    expect(screen.queryByTestId("notifications-end-2026-11-20", hidden)).toBeNull();
  });

  it("ends a date's line on its dot before a month row", async () => {
    workRows = workRows.map((r) => (r.id === "fix-login" ? todoRow("fix-login", "2026-10-30") : r));
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    const hidden = { includeHiddenElements: true };
    expect(screen.getByTestId("notifications-month-2026-11")).toBeOnTheScreen();
    expect(screen.getByTestId("notifications-end-2026-10-30", hidden)).toBeOnTheScreen();
    expect(
      StyleSheet.flatten(screen.getByTestId("notifications-line-2026-10-30", hidden).props.style).marginBottom,
    ).toBeUndefined();
  });

  it("draws the rail in the board's dark: the line and its dot in the strong line, the focus still on its white tile", async () => {
    act(() => setAppearance("dark"));
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    const hidden = { includeHiddenElements: true };
    expect(TIMELINE_RAIL.dark).toEqual({ line: "lineStrong", end: "lineStrong" });
    const strong = THEME.dark.ink.lineStrong;
    expect(strong).toBe("#3d3d43");
    expect(screen.getByTestId("notifications-line-2026-11-15", hidden)).toHaveStyle({ backgroundColor: strong });
    expect(screen.getByTestId("notifications-end-2026-11-15", hidden)).toHaveStyle({ backgroundColor: strong });
    const sun = screen.getByTestId("notifications-focus", hidden);
    expect(sun).toHaveStyle({ backgroundColor: TIMELINE_FOCUS.tile, boxShadow: TIMELINE_FOCUS.shadow });
    expect(within(sun).getByText("Sun", hidden)).toHaveStyle({ color: TIMELINE_FOCUS.today });
    expect(within(sun).getByText("15", hidden)).toHaveStyle({ color: TIMELINE_FOCUS.num });
    act(() => setAppearance("system"));
  });

  it("puts the app's badge 8 over the title in a card, its row at least the badge's 24", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    // Round 81: the card's 4 between lines and 4 more under the badge's row.
    expect(StyleSheet.flatten(screen.getByTestId("reminder-head-todo:fix-login").props.style)).toMatchObject({
      minHeight: 24,
      marginBottom: 4,
    });
    expect(StyleSheet.flatten(card("todo:fix-login").props.style)).toMatchObject({ gap: 4, padding: 16 });
  });

  it("says No reminders today with none, in the empty state with no action, and skeletons while they're read", async () => {
    mockItems = [];
    show();
    expect(await screen.findByText("No reminders today")).toBeOnTheScreen();
    expect(screen.getByTestId("notifications-empty-art", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByTestId("notifications-empty-action")).toBeNull();
    // Round 87: in the middle of the room between the filter and the dock. The list is its frame less the dock (64
    // over the 16 to the screen's foot); since round 93 there is no large title's inset above it.
    expect(StyleSheet.flatten(screen.getByTestId("notifications-empty").props.style)).toMatchObject({
      flexGrow: 1,
      justifyContent: "center",
    });
    const list = screen.getByTestId("notifications-screen");
    await act(async () =>
      fireEvent(list, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 393, height: 852 } } }),
    );
    expect(StyleSheet.flatten(list.props.contentContainerStyle)).toEqual({ minHeight: 852 - (DOCK_HEIGHT + 16) });
    mockItems = null;
    show();
    expect(screen.getByTestId("notifications-loading")).toBeOnTheScreen();
  });

  it("says No reminders today with no apps at all, and No reminders coming up with no add, never loading for ever", async () => {
    // No apps: Home's lines are never read, so Home's reminders never come (useUpNext stays null).
    mockItems = null;
    show({ apps: [], home: false });
    expect(await screen.findByText("No reminders today")).toBeOnTheScreen();
    // Nothing to filter: no app row.
    expect(screen.queryByTestId("notifications-apps")).toBeNull();
    expect(screen.queryByTestId("notifications-loading")).toBeNull();
    expect(screen.queryByTestId("notifications-error")).toBeNull();
    await act(async () => fireEvent.press(tab("up")));
    expect(await screen.findByText("No reminders coming up")).toBeOnTheScreen();
    // No app keeps lists of to-dos: nothing to add.
    expect(screen.queryByTestId("notifications-empty-action")).toBeNull();
    expect(calls.some((c) => c.url.includes("/api/home/now"))).toBe(false);
  });

  it("says Notifications did not load when Home's lines fail, with Try Again", async () => {
    mockItems = null;
    show({ home: false });
    expect(await screen.findByText("Notifications did not load")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Try Again" })).toBeOnTheScreen();
  });

  it("opens a to-do's preview over the list, and Expenses' figure a preview in place, whose Expand opens its app", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    await act(async () => fireEvent.press(card("finance:plan")));
    // Round 93: a tap never leaves the page; the figure's preview, its app's badge, Expand and Close, no foot.
    expect(mockPush).not.toHaveBeenCalled();
    expect(await screen.findByTestId("status-preview")).toBeOnTheScreen();
    expect(screen.getByTestId("status-preview-app")).toHaveTextContent("Expenses");
    expect(screen.queryByTestId("row-preview-voice")).toBeNull();
    await act(async () => fireEvent.press(screen.getByRole("button", { name: "Open in Expenses" })));
    // From here, so its back comes back here (AppPage `openedFrom`), not to Home.
    expect(mockPush).toHaveBeenCalledWith(LINKS.appFromNotifications("finance"));
    expect(screen.queryByTestId("status-preview")).toBeNull();
    expect(LINKS.appFromNotifications("finance")).toBe("/apps/finance?from=notifications");
    // To-do keeps no data config here: its record sheet.
    await act(async () => fireEvent.press(card("todo:fix-login")));
    expect(mockPush).toHaveBeenCalledWith(LINKS.record("todo", "work", "fix-login"));
  });

  it("opens a coming commitment in the shared preview card: Expenses' badge and Close, its name and amount, one badge, start and end under View info", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    await act(async () => fireEvent.press(tab("up")));
    await screen.findByTestId("notifications-day-2026-11-20");
    await act(async () => fireEvent.press(screen.getAllByTestId(/^reminder-card-finance:commitment:netflix:/)[0]));
    // The card over the list (board v111 `SHEETS["n-commit"]`), never the app's page.
    expect(await screen.findByTestId("commitment-preview")).toBeOnTheScreen();
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByRole("header", { name: "Expenses" })).toBeOnTheScreen();
    expect(screen.getByTestId("commitment-preview-title")).toHaveTextContent("Netflix");
    expect(screen.getByTestId("commitment-preview-amount")).toHaveTextContent("RM 55.00");
    // Round 97: one badge, its day each month; when it started and ends are under View info, the foot's trailing end.
    const badges = within(screen.getByTestId("commitment-preview-badges"));
    expect(badges.getAllByText(/./).map((t) => t.props.children)).toEqual(["Day 20 each month"]);
    // It changes through Settings: no Edit, no voice.
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit by voice" })).toBeNull();
    expect(within(screen.getByTestId("commitment-preview-foot")).getByText("View info")).toBeOnTheScreen();
    fireEvent.press(screen.getByText("View info"));
    expect(screen.getByText("From: Jan 2026")).toBeOnTheScreen();
    expect(screen.getByText("Until: Ongoing")).toBeOnTheScreen();
    // Its Close closes it, as every preview's.
    fireEvent.press(screen.getByTestId("commitment-preview-close"));
    await waitFor(() => expect(screen.queryByTestId("commitment-preview")).toBeNull());
  });

  it("a to-do whose app did not load opens its entry's sheet, and the app landing later brings no preview up", async () => {
    const rows = globalThis.fetch;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/api/apps/todo")) throw new TypeError("Network request failed");
      return rows(input, init);
    }) as unknown as typeof fetch;
    // To-do keeps a drawer for its Work list, so its to-dos open their preview, drawn from its bundle.
    const todo = { ...APPS[1], config: { ...APPS[1].config, data: { work: {} } } };
    show({ apps: [APPS[0], todo] as typeof APPS });
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    await act(async () => fireEvent.press(card("todo:fix-login")));
    await waitFor(() => expect(mockPush).toHaveBeenLastCalledWith(LINKS.record("todo", "work", "fix-login")));
    const preview = () => screen.queryByTestId("row-sheet", { includeHiddenElements: true });
    expect(preview()).toBeNull();
    // The entry's sheet reads the same app; once that read lands, nothing comes up over Notifications.
    await act(async () => {
      client.setQueryData(qk.app("todo"), TODO_BUNDLE);
      await new Promise((r) => setTimeout(r, 100));
    });
    expect(preview()).toBeNull();
    expect(mockPush).toHaveBeenCalledTimes(1);
    // The same to-do with its app read opens its preview over the list, as before.
    await act(async () => fireEvent.press(card("todo:fix-login")));
    await waitFor(() => expect(preview()).not.toBeNull());
    expect(mockPush).toHaveBeenCalledTimes(1);
  });
});

describe("Coming up", () => {
  it("lists the next two weeks' open to-dos and commitments by date, timed first", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    await act(async () => fireEvent.press(tab("up")));
    expect(tab("up")).toBeSelected();
    const mon = await screen.findByTestId("notifications-day-2026-11-16");
    expect(
      within(mon)
        .getAllByTestId(/^reminder-card-/)
        .map((c) => c.props.testID),
    ).toEqual(["reminder-card-todo:standup", "reminder-card-todo:parcel"]);
    expect(screen.getByTestId("reminder-right-todo:standup")).toHaveTextContent("10 am");
    expect(
      within(screen.getByTestId("notifications-day-2026-11-19")).getByText("Bring the referral"),
    ).toBeOnTheScreen();
    const fri = screen.getByTestId("notifications-day-2026-11-20");
    expect(within(fri).getByText("Netflix")).toBeOnTheScreen();
    expect(within(fri).getByText("RM 55")).toBeOnTheScreen();
    // Nothing from today or before, and no date in the focus with nothing picked.
    expect(screen.queryByTestId("notifications-day-2026-11-15")).toBeNull();
    expect(screen.queryByTestId("notifications-focus", { includeHiddenElements: true })).toBeNull();
  });

  // Round 88 (founder: "the CTA for the empty placeholder should go because we want to encourage mic use"): no Add a
  // to-do, even with To-do there to add to.
  it("says No reminders coming up with nothing ahead, with nothing to add from it", async () => {
    workRows = [];
    mockFacts = { ...FACTS, commitments: [] };
    show();
    await act(async () => fireEvent.press(tab("up")));
    expect(await screen.findByText("No reminders coming up")).toBeOnTheScreen();
    expect(screen.queryByTestId("notifications-empty-action")).toBeNull();
    expect(screen.queryByText("Add a to-do")).toBeNull();
  });
});

describe("Done", () => {
  // The card laid out 300 wide (a full swipe is past 120), then swiped. Laid out each time: the test's shared values
  // don't outlive a render.
  const swipe = (key: string, dx: number) => {
    fireEvent(screen.getByTestId(`reminder-swipe-${key}`), "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 96 } },
    });
    return act(async () =>
      fireGestureHandler(getByGestureTestId(`reminder-swipe-${key}-pan`), [
        { state: State.BEGAN, translationX: 0 },
        { state: State.ACTIVE, translationX: dx / 2 },
        { state: State.END, translationX: dx },
      ]),
    );
  };
  // Closed, Done is hidden from VoiceOver too (the card's own action reaches it).
  const behind = (key: string) => screen.getByTestId(`reminder-swipe-${key}-behind`, { includeHiddenElements: true });
  const patches = () => calls.filter((c) => c.method === "PATCH");

  it("a swipe left shows one Done, nothing else; Done ticks the to-do off and the undo ring takes it back", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    const key = "todo:fix-login";
    await swipe(key, -80);
    expect(behind(key).props.pointerEvents).toBe("box-none");
    expect(StyleSheet.flatten(behind(key).props.style)).toMatchObject({ position: "absolute", right: 0, width: 76 });
    const done = screen.getByTestId(`reminder-swipe-${key}-done`);
    expect(done).toHaveTextContent("Done");
    expect(screen.queryByText("Later")).toBeNull();
    // The card's corners, the ink, the page's colour for words: no accent.
    expect(StyleSheet.flatten(done.props.style)).toMatchObject({ borderRadius: 16, backgroundColor: SHELF_LIGHT.ink });
    expect(StyleSheet.flatten(within(done).getByText("Done").props.style)).toMatchObject({ color: SHELF_LIGHT.page });
    await act(async () => fireEvent.press(done));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0].url).toMatch(/\/api\/records\/fix-login$/);
    expect(patches()[0].body).toEqual({ data: { done: true }, intent: "tick" });
    // No toast: the ring at the bottom left.
    expect(screen.queryByTestId("flow-toast")).toBeNull();
    const ring = screen.getByTestId("undo-ring");
    expect(ring.props.accessibilityLabel).toBe("Undo Done");
    await act(async () => fireEvent.press(ring));
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[1].body).toEqual({ data: { done: false }, intent: "tick" });
    expect(screen.queryByTestId("undo-ring")).toBeNull();
  });

  it("a short swipe eases back with nothing shown; a full one, past 40% of the card, is done at once", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    const key = "finance:plan";
    await swipe(key, -30);
    expect(behind(key).props.pointerEvents).toBe("none");
    expect(behind(key).props.accessibilityElementsHidden).toBe(true);
    await swipe(key, -110);
    // Short of 40%: it rests open.
    expect(behind(key).props.pointerEvents).toBe("box-none");
    expect(useUpNextHidden.getState().hidden[key]).toBeUndefined();
    const timing = jest.spyOn(Reanimated, "withTiming");
    const delay = jest.spyOn(Reanimated, "withDelay");
    await swipe(key, -130);
    // Out to the left over 220 ms; 200 ms in, the list closes up over its place in 180.
    expect(timing).toHaveBeenCalledWith(expect.closeTo(-330), expect.objectContaining({ duration: 220 }));
    expect(delay).toHaveBeenCalledWith(200, expect.anything());
    expect(timing).toHaveBeenCalledWith(0, expect.objectContaining({ duration: 180 }), expect.any(Function));
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    await waitFor(() => expect(useUpNextHidden.getState().hidden[key]).toBe(midnight.getTime()));
    // Expenses' figure has nothing to tick: it is cleared for the day, and nothing is sent.
    expect(patches()).toHaveLength(0);
    await act(async () => fireEvent.press(screen.getByRole("button", { name: "Undo Done" })));
    expect(useUpNextHidden.getState().hidden).toEqual({});
  });

  it("under Reduce Motion a full swipe still does it, the card fading instead of sliding away", async () => {
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    const delay = jest.spyOn(Reanimated, "withDelay");
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    await swipe("todo:fix-login", -200);
    await waitFor(() => expect(patches()).toHaveLength(1));
    // No slide and no closing up: those wait on the slide.
    expect(delay).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Undo Done" })).toBeOnTheScreen();
  });

  it("VoiceOver's action is Done alone: on Today, on a coming to-do, and nothing on a commitment", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    // Besides the tap's own "activate".
    const names = (key: string) =>
      (card(key).props.accessibilityActions ?? [])
        .map((a: { name: string }) => a.name)
        .filter((n: string) => n !== "activate");
    expect(names("finance:plan")).toEqual(["done"]);
    await act(async () =>
      fireEvent(card("todo:fix-login"), "accessibilityAction", { nativeEvent: { actionName: "done" } }),
    );
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(screen.getByTestId("undo-ring").props.accessibilityLabel).toBe("Undo Done");
    await act(async () => fireEvent.press(tab("up")));
    await screen.findByTestId("notifications-day-2026-11-16");
    expect(names("todo:standup")).toEqual(["done"]);
    const netflix = screen.getAllByTestId(/^reminder-card-finance:commitment:/)[0];
    expect(names(netflix.props.testID.replace("reminder-card-", ""))).toEqual([]);
  });
});

describe("Pick a day and Home's line", () => {
  it("draws its title in the page, 700 28/34 as an app page's name, with Pick a day beside it (round 93)", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    expect(screen.getByRole("header", { name: "Notifications" })).toHaveStyle({
      fontFamily: "Geist-Bold",
      fontSize: 28,
      lineHeight: 34,
      letterSpacing: -0.56,
    });
    const button = screen.getByRole("button", { name: "Pick a day" });
    expect(StyleSheet.flatten(button.props.style)).toMatchObject({ width: 44, height: 44, borderRadius: 22 });
    expect(screen.queryByRole("button", { name: "Settings" })).toBeNull();
  });

  it("opens the month popup: reminders dotted, days before today spent, a pick goes to its day and closes", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    await act(async () => fireEvent.press(screen.getByRole("button", { name: "Pick a day" })));
    expect(screen.getByTestId("pick-day")).toBeOnTheScreen();
    expect(screen.getByText("November 2026")).toBeOnTheScreen();
    // Today (Sun 15) and the days Coming up has something on.
    for (const day of [TODAY, "2026-11-16", "2026-11-19", "2026-11-20"])
      expect(screen.getByTestId(`pick-day-dot-${day}`)).toBeOnTheScreen();
    expect(screen.queryByTestId("pick-day-dot-2026-11-17")).toBeNull();
    expect(screen.getByLabelText("Sunday 15 November, today, has notifications")).toBeOnTheScreen();
    expect(screen.getByTestId("pick-day-today")).toBeOnTheScreen();
    expect(screen.queryByTestId("pick-day-picked")).toBeNull();
    expect(screen.getByTestId("pick-day-2026-11-14")).toBeDisabled();
    // Only November has reminders: no other month.
    expect(screen.getByRole("button", { name: "Earlier month" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Later month" })).toBeDisabled();
    await act(async () => fireEvent.press(screen.getByTestId("pick-day-2026-11-19")));
    expect(screen.queryByTestId("pick-day")).toBeNull();
    expect(useNotificationsDay.getState().picked).toBe("2026-11-19");
    expect(tab("up")).toBeSelected();
    // Open again: the day picked on the grey disc; Close leaves the pick as it was.
    await act(async () => fireEvent.press(screen.getByRole("button", { name: "Pick a day" })));
    expect(within(screen.getByTestId("pick-day-2026-11-19")).getByTestId("pick-day-picked")).toBeOnTheScreen();
    await act(async () => fireEvent.press(screen.getByTestId("pick-day-close")));
    expect(screen.queryByTestId("pick-day")).toBeNull();
    expect(useNotificationsDay.getState().picked).toBe("2026-11-19");
  });

  it("a later day goes to Coming up on the soft grey tile, a × under it; an empty one says No reminders", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    await act(async () => useNotificationsDay.getState().pick("2026-11-19"));
    expect(tab("up")).toBeSelected();
    const thu = await screen.findByTestId("notifications-day-2026-11-19");
    // Round 93: a picked later day on the soft grey, no shadow (the white tile is today's), its weekday grey.
    const picked = within(thu).getByTestId("notifications-focus", { includeHiddenElements: true });
    expect(picked).toHaveStyle({ backgroundColor: SHELF_LIGHT.surface });
    expect(StyleSheet.flatten(picked.props.style).boxShadow).toBeUndefined();
    expect(within(picked).getByText("Thu", { includeHiddenElements: true })).toHaveStyle({
      color: SHELF_LIGHT.ink3,
      fontFamily: "Geist-Medium",
    });
    expect(within(picked).getByText("19", { includeHiddenElements: true })).toHaveStyle({ color: SHELF_LIGHT.ink });
    // The × under its tile: 24 across, 8 under the 52 tile, centred on the 44 rail.
    const clear = within(thu).getByRole("button", { name: "Clear the day" });
    expect(StyleSheet.flatten(clear.props.style)).toMatchObject({ top: 60, left: 10, width: 24, height: 24 });
    await act(async () => useNotificationsDay.getState().pick("2026-11-22"));
    const sun = await screen.findByTestId("notifications-day-2026-11-22");
    expect(sun.props.accessibilityLabel).toMatch(/, no reminders$/);
    // One quiet line level with the tile, no art, no date (the tile shows it), nothing to add.
    expect(within(sun).getByTestId("notifications-none-2026-11-22")).toHaveTextContent("No reminders");
    expect(within(sun).getByTestId("notifications-none-2026-11-22")).toHaveStyle({
      fontSize: 16,
      lineHeight: 22,
      paddingVertical: 15,
      color: SHELF_LIGHT.ink3,
    });
    expect(screen.queryByTestId("notifications-empty-art", { includeHiddenElements: true })).toBeNull();
    // The × clears the pick, and the empty day goes with it.
    await act(async () => fireEvent.press(within(sun).getByRole("button", { name: "Clear the day" })));
    expect(useNotificationsDay.getState().picked).toBeNull();
    expect(screen.queryByTestId("notifications-day-2026-11-22")).toBeNull();
    expect(screen.queryByRole("button", { name: "Clear the day" })).toBeNull();
    // Today goes back to Today, its white tile with no ×.
    await act(async () => useNotificationsDay.getState().pick(TODAY));
    expect(tab("today")).toBeSelected();
    expect(screen.queryByRole("button", { name: "Clear the day" })).toBeNull();
  });

  it("Home's line always lands on Today, on All", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    await act(async () => fireEvent.press(tab("up")));
    await act(async () => fireEvent.press(screen.getByTestId("notifications-app-finance")));
    await act(async () => useNotificationsDay.getState().showToday());
    expect(tab("today")).toBeSelected();
    expect(screen.getByTestId("notifications-app-all")).toBeSelected();
  });
});

// Board v103 (rounds 76 and 77): a quiet row under the switch, All then each app that sends reminders.
describe("the app filter", () => {
  it("offers All and each app, the picked one Medium ink on the soft grey, the rest plain grey words", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    const options = within(screen.getByTestId("notifications-apps")).getAllByRole("button");
    expect(options.map((o) => o.props.accessibilityLabel)).toEqual(["All", "Expenses", "To-do"]);
    const all = screen.getByTestId("notifications-app-all");
    expect(all).toBeSelected();
    expect(StyleSheet.flatten(all.props.style)).toMatchObject({ minHeight: 44, paddingHorizontal: 2 });
    const words = (value: string) => within(screen.getByTestId(`notifications-app-${value}`)).getByText(/./);
    expect(StyleSheet.flatten(words("all").props.style)).toMatchObject({
      fontFamily: "Geist-Medium",
      fontSize: 16,
      lineHeight: 22,
      color: SHELF_LIGHT.ink,
    });
    expect(StyleSheet.flatten(words("todo").props.style)).toMatchObject({
      fontFamily: "Geist-Regular",
      color: SHELF_LIGHT.ink3,
    });
  });

  it("narrows both tabs and Pick a day's dots to the app picked, a view only", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    const before = cards().length;
    await act(async () => fireEvent.press(screen.getByTestId("notifications-app-finance")));
    expect(screen.getByTestId("notifications-app-finance")).toBeSelected();
    expect(cards().map((c) => c.props.testID)).toEqual(
      expect.arrayContaining([expect.stringMatching(/^reminder-card-finance:/)]),
    );
    expect(cards().every((c) => /^reminder-card-finance:/.test(c.props.testID))).toBe(true);
    expect(cards().length).toBeLessThan(before);
    // Coming up: only Expenses' commitment; the popup's dots follow.
    await act(async () => fireEvent.press(tab("up")));
    expect(cards().every((c) => /^reminder-card-finance:/.test(c.props.testID))).toBe(true);
    const dots = () =>
      screen.queryAllByTestId(/^pick-day-dot-/).map((d) => String(d.props.testID).slice("pick-day-dot-".length));
    await act(async () => fireEvent.press(screen.getByRole("button", { name: "Pick a day" })));
    expect(dots()).toEqual([TODAY, "2026-11-20"]);
    await act(async () => fireEvent.press(screen.getByTestId("pick-day-close")));
    await act(async () => fireEvent.press(screen.getByTestId("notifications-app-all")));
    await act(async () => fireEvent.press(screen.getByRole("button", { name: "Pick a day" })));
    expect(dots()).toEqual([TODAY, "2026-11-16", "2026-11-19", "2026-11-20"]);
  });
});

describe("the grid behind the title (board v103)", () => {
  it("draws 40 pt hairlines on each cell's far edge, the ink at 7%, fading out over its last 36", () => {
    expect(gridPath(100, 106)).toBe("M39.5 0V106M79.5 0V106M0 39.5H100M0 79.5H100");
    expect(TITLE_GRID).toMatchObject({ cell: 40, line: 1, share: 0.07, fade: 36 });
    render(<TitleGrid height={106} />);
    const grid = screen.getByTestId("notifications-grid", { includeHiddenElements: true });
    expect(StyleSheet.flatten(grid.props.style)).toMatchObject({ position: "absolute", bottom: 0, height: 106 });
    expect(grid.props.pointerEvents).toBe("none");
  });

  it("draws nothing until it knows where the switch is", () => {
    render(<TitleGrid height={0} />);
    expect(screen.queryByTestId("notifications-grid", { includeHiddenElements: true })).toBeNull();
  });
});

describe("the screen", () => {
  it("opens a linked entry's capture over Notifications, once", async () => {
    mockParams = { entry: "cap-1" };
    const { rerender } = show();
    expect(mockPush).toHaveBeenCalledWith(LINKS.capture("cap-1"));
    rerender(<NotificationsScreen />);
    expect(mockPush).toHaveBeenCalledTimes(1);
  });

  it("fades its cards into the page at the bar and pads the list's end past the fade", () => {
    show();
    const fade = StyleSheet.flatten(screen.getByTestId("tab-bar-edge").props.style);
    expect(fade.experimental_backgroundImage).toBe(THEME.light.pageEdge);
    expect(fade.height).toBe(DOCK_HEIGHT + 16 + 8 + 24);
    const list = screen.UNSAFE_getByType(ScrollView);
    expect(StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom).toBe(fade.height);
    expect(list.props.scrollIndicatorInsets).toEqual({ bottom: fade.height });
  });

  it("fades into the board's dark page in dark mode, never the old band black", () => {
    act(() => setAppearance("dark"));
    show();
    const fade = StyleSheet.flatten(screen.getByTestId("tab-bar-edge").props.style);
    expect(fade.experimental_backgroundImage).toBe(THEME.dark.pageEdge);
    expect(fade.experimental_backgroundImage).toContain("#121214");
    act(() => setAppearance("system"));
  });
});

// Board v103 `.n-seg` and `n-tab`/`n-app`: the switch held at the page's top, and a tab or an app shown from the top.
// Since round 93 the page has no native large title: the list starts under the status bar and rests at 0.
describe("scrolling", () => {
  const list = () => screen.UNSAFE_getByType(ScrollView);
  const scrollTo = () => list().instance.scrollTo as jest.Mock;
  const report = (y: number) => fireEvent.scroll(list(), { nativeEvent: { contentOffset: { x: 0, y } } });
  const layout = (id: string, y: number, height: number) =>
    fireEvent(screen.getByTestId(id), "layout", { nativeEvent: { layout: { x: 0, y, width: 393, height } } });
  beforeEach(() => {
    mockFocus.clear();
  });

  it("holds the switch at the list's top edge, with a hairline once rows pass under it", () => {
    show();
    expect(list().props.stickyHeaderIndices).toEqual([1]);
    expect(list().props.StickyHeaderComponent).toBe(HeldUnderBar);
    // No large title's inset to scroll into, and no offset past the content's end.
    expect(list().props.contentInsetAdjustmentBehavior).toBe("never");
    expect(list().props.scrollToOverflowEnabled).toBeUndefined();

    const scroll = new Animated.Value(0);
    render(
      <HeldUnderBar onLayout={() => {}} scrollAnimatedValue={scroll}>
        <Text>Today</Text>
      </HeldUnderBar>,
    );
    fireEvent(screen.getByTestId("notifications-held"), "layout", {
      nativeEvent: { layout: { x: 0, y: 70, width: 393, height: 57 } },
    });
    const value = (node: Animated.AnimatedInterpolation<number>) =>
      (node as unknown as { __getValue(): number }).__getValue();
    // At rest, and as the title scrolls away: where it is, no hairline.
    for (const y of [0, 40, 70]) {
      scroll.setValue(y);
      expect(value(heldShift(scroll, 70))).toBe(0);
      expect(value(heldLine(scroll, 70))).toBe(0);
    }
    // Past it: it moves down as far as the list moves up, and the hairline is in.
    act(() => scroll.setValue(400));
    expect(screen.getByTestId("notifications-held")).toHaveStyle({ transform: [{ translateY: 330 }] });
    expect(screen.getByTestId("notifications-held-line")).toHaveStyle({
      position: "absolute",
      bottom: 0,
      height: 1,
      backgroundColor: COLORS.line,
      opacity: 1,
    });
  });

  it("shows a tab's list from the top: gliding from near it, at once from far down", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    scrollTo().mockClear();
    // At the top already: the list changes in place.
    await act(async () => fireEvent.press(tab("up")));
    expect(scrollTo()).not.toHaveBeenCalled();
    // Far down the list: at once.
    report(420);
    await act(async () => fireEvent.press(tab("today")));
    expect(scrollTo()).toHaveBeenLastCalledWith({ y: 0, animated: false });
    // Only the title (44) scrolled away, short of the switch's foot: it glides back.
    await act(async () => {
      layout("notifications-title", 8, 44);
      layout("notifications-switch", 0, 57);
    });
    report(40);
    await act(async () => fireEvent.press(screen.getByTestId("notifications-app-finance")));
    expect(scrollTo()).toHaveBeenLastCalledWith({ y: 0, animated: true });
  });

  it("brings a picked day's date just under the held switch, never above the list's top", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    scrollTo().mockClear();
    await act(async () => useNotificationsDay.getState().pick("2026-11-22"));
    const sun = await screen.findByTestId("notifications-day-2026-11-22");
    // The switch 57 tall, the body 180 down the list, the picked group 600 into it.
    await act(async () => {
      layout("notifications-switch", 0, 57);
      layout("notifications-body", 180, 900);
      fireEvent(sun, "layout", { nativeEvent: { layout: { x: 0, y: 600, width: 353, height: 92 } } });
    });
    expect(scrollTo()).toHaveBeenLastCalledWith({ y: 180 + 600 - 57 - 4, animated: true });
  });

  it("Home's line brings it back at its top once it is in front", async () => {
    show();
    await waitFor(() => expect(cards().length).toBeGreaterThan(0));
    report(300);
    scrollTo().mockClear();
    await act(async () => useNotificationsDay.getState().showToday());
    // Still behind Home: nothing moves yet.
    expect(scrollTo()).not.toHaveBeenCalled();
    await act(async () => {
      mockFocus.forEach((effect) => effect());
      await new Promise((done) => setTimeout(done, 50));
    });
    expect(scrollTo()).toHaveBeenCalledWith({ y: 0, animated: false });
  });
});
