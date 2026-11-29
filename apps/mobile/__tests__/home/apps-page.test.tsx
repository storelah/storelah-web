// Home's first page, the Shelf (features/home/AppsPage.tsx, AskAi.tsx, RemindersLine.tsx, Shelf.tsx, RecentlyAdded.tsx;
// the Templates board's v88): the wordmark with Ask AI on its row and its sheet; the reminders line ("You have 6 new
// reminders today") opening Notifications on Today; one poster per app in its template's colours (Expenses' figure in
// whole ringgit, To-do's this week), the whole poster opening the app's page and its "+" opening its add form in its
// own look; the Templates tile last, with a dot a poster; then Recently added across the apps, six rows and six more.
// A failed read says so once. The Messages sheet (Messages.tsx), no longer opened from Home, is tested on its own until
// Notifications' cards take it over.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import type { ReactNode } from "react";
import { Linking, StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { HomeNowResponse } from "@storelah/shared/api/contracts";
import { aina } from "@storelah/shared/templates/expenses-sample";
import { appConfigOf } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC, TODO_NOTIFY } from "@storelah/shared/templates/todo";
import { contrast } from "@storelah/shared/theme/palettes";

import { AppsPage, wholeRinggit } from "@/features/home/AppsPage";
import { REMINDERS_LINE, RemindersLine } from "@/features/home/RemindersLine";
import { SHELF } from "@/features/home/layout";
import { DONE_MS, Messages, PILL, TICK } from "@/features/home/Messages";
import { useTickDue, useUpNext } from "@/features/home/up-next";
import { useApps } from "@/lib/api/queries/apps";
import { useNotificationsDay } from "@/store/notifications-day";
import { FlowToast, useFlowToast } from "@/features/numbers/FlowToast";
import { qk } from "@/lib/api/queries/keys";
import { useUpNextHidden } from "@/store/up-next";
import { PortalScope } from "@/ui/Portal";
import { CapTextScale, TEXT_SCALE_CAP } from "@/ui/Text";
import { useHomeStore } from "@/store/home";
import {
  APPS_PAGE_LOOK,
  BLUE_POSTER,
  EXPENSES_POSTER,
  LookProvider,
  lookOf,
  SHELF_DARK,
  SHELF_LIGHT,
  TODO_POSTER,
} from "@/ui/tokens";

import { EXPENSES_V2 } from "../../../../packages/shared/test/expenses-v2";

const mockPush = jest.fn();
const mockNavigate = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush, navigate: mockNavigate }) }));

// An iPhone's 393 pt wide screen: the shelf's rests are measured against it. Text at the default size unless a test
// sets Dynamic Type's scale.
let mockFontScale = 1;
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({ width: 393, height: 852, scale: 3, fontScale: mockFontScale }),
}));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: () => ({ state: "ready" }) }));
// Home's clock: 1 pm on Sunday 15 Nov (Recently added says how long ago against it).
jest.mock("@/lib/now", () => ({ useNow: () => "2026-11-15T13:00" }));

const TODAY = "2026-11-15";
type Line = HomeNowResponse["entries"][number];
const todo = (id: string, over: Partial<Line> = {}): Line => ({
  id: `app-todo:today:${id}`,
  appSlug: "todo",
  appName: "To-do",
  emoji: "📝",
  rule: "today",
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
const OVERDUE = todo("Fix the login bug on Android", {
  id: "app-todo:overdue:fix",
  rule: "overdue",
  kind: "overdue",
  when: "13 Nov",
  late: true,
});
const RENT: Line = todo("rent", {
  id: "app-exp:leaving:rent",
  appSlug: "finance",
  appName: "Expenses",
  emoji: "💸",
  rule: "leaving",
  subject: "Rent RM 750",
  detail: "Leaves today",
  when: "Today",
  collectionId: null,
  doneField: null,
});
const CARDS: HomeNowResponse["cards"] = [
  {
    appSlug: "finance",
    appName: "Expenses",
    templateSlug: "personal-finance",
    figure: "RM 12.40",
    caption: "left today",
    pill: "9 days to payday",
  },
  { appSlug: "todo", appName: "To-do", templateSlug: "todo", figure: "2", caption: "due today", pill: "1 overdue" },
];
const field = (key: string, type: string) => ({
  id: key,
  key,
  label: key,
  type,
  options: {},
  required: false,
  position: 0,
});
const col = (id: string, key: string, label: string) => ({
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
    field("amount", "currency"),
    field("date", "date"),
    field("time", "text"),
    field("done", "boolean"),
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
    config: {
      engine: { kind: "pay_month_money" },
      layout: { home: { entries: { table: "expenses", title: "what", value: [{ field: "amount" }], day: "date" } } },
    },
    createdAt: "2026-11-01T00:00:00Z",
    collections: [col("c-exp", "expenses", "Spending")],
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
    config: {
      notify: TODO_NOTIFY,
      layout: {
        lists: ["work", "personal"],
        home: { recent: { heading: "Recently added", title: "what", due: "date", time: "time", done: "done" } },
      },
    },
    createdAt: "2026-11-01T00:00:00Z",
    collections: [col("c-work", "work", "Work"), col("c-personal", "personal", "Personal")],
  },
];

/** Expenses' bundle: GET /api/apps/finance, whose tables "Add a spend" draws its form from. */
const BUNDLE = {
  app: { slug: "finance", name: "Expenses", config: appConfigOf(EXPENSES_V2), templateSlug: "personal-finance" },
  today: TODAY,
  components: [],
  collections: EXPENSES_V2.collections.map((c) => ({
    id: `col-${c.key}`,
    key: c.key,
    label: c.label,
    writePolicy: c.write ?? "open",
    signedFieldKey: c.signedField ?? null,
    dateFieldKey: "date",
    fields: c.fields,
  })),
};

/** To-do's bundle: GET /api/apps/todo, whose lists "Add a to-do" draws its form from. */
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

/** The Messages pill and its sheet on their own, fed as Home fed them before v88. */
function MessagesOnly() {
  const apps = useApps().data?.apps ?? [];
  const items = useUpNext();
  const tick = useTickDue();
  return (
    <Messages
      items={items}
      apps={apps.map((a) => ({ slug: a.slug, name: a.name, templateSlug: a.templateSlug }))}
      onOpen={(slug) => mockPush(`/apps/${slug}`)}
      onTick={tick}
    />
  );
}

/** What renderPage draws: Home's page, or the Messages sheet alone. */
let Page: (props: { endSeq?: number }) => ReactNode = AppsPage;

let client: QueryClient;
function renderPage(
  entries: Line[],
  {
    money = true,
    now = true,
    bundle = true,
    apps = APPS,
    cards = CARDS,
  }: {
    money?: boolean;
    now?: boolean;
    bundle?: boolean;
    apps?: unknown[] | null;
    cards?: HomeNowResponse["cards"];
  } = {},
) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  // `apps: null`: none kept on the phone, so the page reads them.
  if (apps) client.setQueryData(qk.apps, { apps });
  if (now) client.setQueryData(qk.homeNow, { day: TODAY, entries, cards });
  if (money) client.setQueryData(qk.money("finance"), { facts: aina() });
  if (bundle) {
    client.setQueryData(qk.app("finance"), BUNDLE);
    client.setQueryData(qk.app("todo"), TODO_BUNDLE);
  }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 393, height: 852 },
        insets: { top: 59, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        {/* Home's own look on its apps page (HomeScreen). */}
        <LookProvider look={APPS_PAGE_LOOK}>
          <PortalScope>
            {children}
            <FlowToast />
          </PortalScope>
        </LookProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
  return render(<Page />, { wrapper });
}

let calls: { url: string; method: string; body: unknown }[] = [];
let mockOpenURL: jest.SpyInstance;
let before: typeof fetch;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
beforeEach(() => {
  mockPush.mockClear();
  mockNavigate.mockClear();
  mockOpenURL = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  calls = [];
  before = globalThis.fetch;
  globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const record = /\/api\/records\/([^/?]+)$/.exec(url);
    if (record && method === "GET") return json({ collectionId: "c-work", row: { id: record[1], data: {} } });
    if (method === "PATCH") return json({ ok: true, id: record?.[1] });
    if (url.includes("/rows")) return json({ rows: [], nextCursor: null });
    // Reads again as the phone last had them (a tick's settling reads Home's lines again).
    if (url.includes("/api/home/now")) return json(client.getQueryData(qk.homeNow));
    if (/\/api\/apps$/.test(url)) return json(client.getQueryData(qk.apps));
    if (url.includes("/money"))
      return client.getQueryData(qk.money("finance")) ? json({ facts: aina() }) : json({}, 404);
    return json({});
  }) as unknown as typeof fetch;
  useUpNextHidden.setState({ hidden: {}, off: {} });
  useHomeStore.setState({ slug: null, appsPage: true });
  useFlowToast.getState().clear();
});
afterEach(() => {
  mockFontScale = 1;
  mockOpenURL.mockRestore();
  globalThis.fetch = before;
  // A test that draws one part alone makes no client.
  client?.clear();
  jest.useRealTimers();
});

const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const toast = () => screen.getAllByTestId("flow-toast")[0];
const later = (key: string) =>
  fireEvent(screen.getByTestId(`messages-row-${key}`), "accessibilityAction", { nativeEvent: { actionName: "later" } });
const OVERDUE_KEY = "todo:Fix the login bug on Android";
const PLAN_KEY = "finance:plan";

/** The tile opened: the sheet. */
async function openSheet() {
  await act(async () => press("messages-tile"));
  return screen.getByTestId("messages-sheet");
}

describe("Messages (no longer on Home; the sheet waits for Notifications' cards)", () => {
  beforeEach(() => {
    Page = MessagesOnly;
  });
  afterEach(() => {
    Page = AppsPage;
  });

  it("is one pill: the count at 32 pt with a 30 pt chevron, 60 tall, the whole pill the button", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck"), RENT]);
    // No section title and no "…": just the pill.
    expect(screen.queryByTestId("messages-title")).toBeNull();
    expect(screen.queryByRole("button", { name: "Show items from" })).toBeNull();
    // Overdue, Expenses' plan, today's to-do, the commitment leaving today: 4.
    const count = screen.getByTestId("messages-count");
    expect(count).toHaveTextContent("4 new messages");
    expect(StyleSheet.flatten(count.props.style)).toMatchObject({
      fontSize: 32,
      lineHeight: 38,
      letterSpacing: -1.12,
      fontFamily: "Geist-SemiBold",
      color: SHELF_LIGHT.msgInk,
    });
    expect(screen.queryByText("Fix the login bug on Android")).toBeNull();
    const pill = screen.getByTestId("messages-tile");
    expect(pill.props.accessibilityLabel).toBe("4 new messages");
    expect(StyleSheet.flatten(pill.props.style)).toMatchObject({
      minHeight: PILL.height,
      borderRadius: 30,
      paddingLeft: 24,
      paddingRight: 12,
      backgroundColor: SHELF_LIGHT.msg,
    });
    expect(PILL).toMatchObject({ height: 60, chevron: 30 });
    // Its words on its fill, light and dark, and the quiet pill's.
    expect(contrast(SHELF_LIGHT.msgInk, SHELF_LIGHT.msg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(SHELF_DARK.msgInk, SHELF_DARK.msg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(SHELF_LIGHT.ink2, SHELF_LIGHT.calm)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(SHELF_DARK.ink2, SHELF_DARK.calm)).toBeGreaterThanOrEqual(4.5);
  });

  it("says one new message in the singular, and All caught up in a quiet grey pill that still opens the sheet", async () => {
    renderPage([OVERDUE], { money: false });
    await waitFor(() => expect(screen.getByTestId("messages-count")).toHaveTextContent("1 new message"));
    useUpNextHidden.getState().hide(OVERDUE_KEY, 60);
    await waitFor(() => expect(screen.getByTestId("messages-count")).toHaveTextContent("All caught up"));
    const pill = screen.getByTestId("messages-tile");
    expect(StyleSheet.flatten(pill.props.style)).toMatchObject({ backgroundColor: SHELF_LIGHT.calm, paddingRight: 24 });
    expect(StyleSheet.flatten(screen.getByTestId("messages-count").props.style).color).toBe(SHELF_LIGHT.ink2);
    expect(pill.props.accessibilityLabel).toBe("All caught up");
    const sheet = await openSheet();
    expect(within(sheet).getByText("You're all caught up.")).toBeOnTheScreen();
  });

  it("opens the sheet with each app's rows under its badge, in the apps' order, one line a row: a title and its when or how much", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck"), RENT]);
    const sheet = await openSheet();
    expect(within(sheet).getByRole("header", { name: "Messages" })).toBeOnTheScreen();
    // A group an app, under the app's badge in its poster's colours; no cards and no other words.
    expect(
      within(sheet)
        .getAllByTestId(/^messages-group-title-/)
        .map((h) => h.props.accessibilityLabel),
    ).toEqual(["Expenses", "To-do"]);
    const badge = (slug: string) => StyleSheet.flatten(screen.getByTestId(`messages-badge-${slug}`).props.style);
    expect(badge("finance")).toMatchObject({ height: 20, backgroundColor: EXPENSES_POSTER.badge.fill });
    expect(badge("todo")).toMatchObject({ height: 20, backgroundColor: TODO_POSTER.badge.fill });
    const head = (slug: string) => StyleSheet.flatten(screen.getByTestId(`messages-group-title-${slug}`).props.style);
    expect(head("finance")).toMatchObject({ marginTop: 2, paddingBottom: 6 });
    expect(head("todo")).toMatchObject({ marginTop: 18, paddingBottom: 6 });
    expect(screen.queryByTestId("messages-card-todo")).toBeNull();
    expect(screen.queryByTestId(/^messages-meta-/)).toBeNull();
    const right = (key: string) => screen.getByTestId(`messages-right-${key}`).props.children;
    const title = (key: string) => within(screen.getByTestId(`messages-open-${key}`));
    expect(title(PLAN_KEY).getByText("Over plan so far")).toBeOnTheScreen();
    expect(right(PLAN_KEY)).toMatch(/^RM [\d,]+$/);
    expect(title("finance:rent").getByText("Rent leaves today")).toBeOnTheScreen();
    expect(right("finance:rent")).toBe("RM 750");
    expect(right(OVERDUE_KEY)).toBe("Overdue, 13th Nov");
    expect(right("todo:Review the pricing deck")).toBe("Due today, 8 pm");
    // Each app's rows in order: Expenses' first, as the apps are.
    expect(screen.getAllByTestId(/^messages-row-/).map((r) => r.props.testID)).toEqual([
      `messages-row-${PLAN_KEY}`,
      "messages-row-finance:rent",
      `messages-row-${OVERDUE_KEY}`,
      "messages-row-todo:Review the pricing deck",
    ]);
    // A hairline between rows, none between a badge and its first row; the row itself draws no border (it reaches into
    // the gutter, and its line starts at the row's edge).
    expect(screen.queryByTestId(`messages-line-${PLAN_KEY}`)).toBeNull();
    expect(StyleSheet.flatten(screen.getByTestId("messages-line-finance:rent").props.style)).toEqual({
      height: 1,
      backgroundColor: SHELF_LIGHT.line,
    });
    expect(screen.queryByTestId(`messages-line-${OVERDUE_KEY}`)).toBeNull();
    for (const key of [PLAN_KEY, "finance:rent", OVERDUE_KEY]) {
      expect(StyleSheet.flatten(screen.getByTestId(`messages-row-${key}`).props.style).borderTopWidth).toBeUndefined();
    }
    // The right side in the lighter grey, late ones too, on the page's white.
    for (const key of [PLAN_KEY, OVERDUE_KEY, "todo:Review the pricing deck"]) {
      expect(StyleSheet.flatten(screen.getByTestId(`messages-right-${key}`).props.style).color).toBe(SHELF_LIGHT.ink3);
    }
    expect(contrast(SHELF_LIGHT.ink3, SHELF_LIGHT.page)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(SHELF_DARK.ink3, SHELF_DARK.page)).toBeGreaterThanOrEqual(4.5);
    // The tick: a 20 pt circle with a 1 pt ring, in a 44 pt target; the row one 52 pt line.
    expect(StyleSheet.flatten(screen.getByTestId(`messages-done-${OVERDUE_KEY}`).props.style)).toMatchObject({
      width: 44,
      height: 44,
    });
    expect(StyleSheet.flatten(screen.getByTestId(`messages-ring-${OVERDUE_KEY}`).props.style)).toMatchObject({
      width: 20,
      height: 20,
      borderWidth: 1,
      borderColor: SHELF_LIGHT.tick,
    });
    expect(TICK).toEqual({ size: 20, ring: 1, hit: 44, row: 52, reach: 12 });
    // The whole 44 pt target is inside every view that clips it (React Native drops touches outside a clipping view):
    // the row (it clips for the swipe) and the list (a scroll always clips). The circle still lines up with the badge.
    const list = screen.getByTestId("messages-list");
    const scroll = StyleSheet.flatten(list.props.style);
    const body = StyleSheet.flatten(list.props.contentContainerStyle);
    const row = StyleSheet.flatten(screen.getByTestId(`messages-row-${OVERDUE_KEY}`).props.style);
    const tick = StyleSheet.flatten(screen.getByTestId(`messages-done-${OVERDUE_KEY}`).props.style);
    expect(row.overflow).toBe("hidden");
    const rowInList = Number(body.paddingLeft) + Number(row.marginLeft ?? 0);
    const tickInRow = Number(row.paddingLeft ?? 0) + Number(tick.marginLeft ?? 0);
    expect(rowInList).toBeGreaterThanOrEqual(0);
    expect(tickInRow).toBeGreaterThanOrEqual(0);
    const badgeInSheet = Number(scroll.marginLeft ?? 0) + Number(body.paddingLeft);
    const circleInSheet = Number(scroll.marginLeft ?? 0) + rowInList + tickInRow + (TICK.hit - TICK.size) / 2;
    expect(badgeInSheet).toBe(4);
    expect(circleInSheet).toBe(badgeInSheet);
    // "…" sits in the sheet's header beside the close.
    expect(within(sheet).getByRole("button", { name: "Show items from" })).toBeOnTheScreen();
    // A title opens its app and closes the sheet.
    press(`messages-open-${OVERDUE_KEY}`);
    expect(mockPush).toHaveBeenLastCalledWith("/apps/todo");
    expect(screen.queryByTestId("messages-sheet")).toBeNull();
  });

  it("Done on a to-do ticks its circle, ticks it off in To-do, and Undo puts it back", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck")], { money: false });
    await waitFor(() => expect(screen.getByTestId("messages-count")).toHaveTextContent("2 new messages"));
    await openSheet();
    act(() => press(`messages-done-${OVERDUE_KEY}`));
    expect(screen.getByTestId("messages-ticked")).toBeOnTheScreen();
    // A second tap meanwhile does nothing, and nothing is sent until the tick has shown.
    act(() => press(`messages-done-${OVERDUE_KEY}`));
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    await act(async () => new Promise((r) => setTimeout(r, DONE_MS)));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1));
    const patch = calls.find((c) => c.method === "PATCH");
    expect(decodeURIComponent(patch?.url ?? "")).toMatch(/\/api\/records\/Fix the login bug on Android$/);
    expect(patch?.body).toEqual({ data: { done: true }, intent: "tick" });
    // Its row is gone at once; the toast says so, and the sheet offers Undo.
    await waitFor(() => expect(screen.queryByTestId(`messages-row-${OVERDUE_KEY}`)).toBeNull());
    expect(toast()).toHaveTextContent(/^Done, and ticked off in To-do/);
    expect(screen.getByTestId("messages-count")).toHaveTextContent("1 new message");
    await act(async () => press("messages-undo"));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(2));
    expect(calls.filter((c) => c.method === "PATCH")[1].body).toEqual({ data: { done: false }, intent: "tick" });
    expect(screen.queryByTestId("messages-undo")).toBeNull();
  });

  it("Done on an alert only clears it, for the rest of the day, and Undo brings it back", async () => {
    renderPage([OVERDUE]);
    await openSheet();
    await act(async () => press(`messages-done-${PLAN_KEY}`));
    await waitFor(() => expect(screen.queryByTestId(`messages-row-${PLAN_KEY}`)).toBeNull());
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    const until = useUpNextHidden.getState().hidden[PLAN_KEY];
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    expect(until).toBe(midnight.getTime());
    expect(toast()).toHaveTextContent(/^Done/);
    await act(async () => press("messages-undo"));
    await waitFor(() => expect(screen.getByTestId(`messages-row-${PLAN_KEY}`)).toBeOnTheScreen());
    expect(useUpNextHidden.getState().hidden).toEqual({});
  });

  it("Later hides a row for an hour from its action, or for the time picked once a swipe shows it, with Undo", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck")], { money: false });
    await waitFor(() => expect(screen.getByTestId("messages-count")).toHaveTextContent("2 new messages"));
    await openSheet();
    const before = Date.now();
    await act(async () => later(OVERDUE_KEY));
    expect(useUpNextHidden.getState().hidden[OVERDUE_KEY]).toBeGreaterThanOrEqual(before + 60 * 60_000);
    expect(toast()).toHaveTextContent(/^Reminder in 1 hour/);
    expect(screen.queryByTestId(`messages-row-${OVERDUE_KEY}`)).toBeNull();
    await act(async () => press("messages-undo"));
    await waitFor(() => expect(screen.getByTestId(`messages-row-${OVERDUE_KEY}`)).toBeOnTheScreen());
    // A swipe left shows Later under the row's end; it opens the reminder times.
    const key = "todo:Review the pricing deck";
    await act(async () =>
      fireGestureHandler(getByGestureTestId(`messages-swipe-${key}`), [
        { state: State.BEGAN, translationX: 0 },
        { state: State.ACTIVE, translationX: -40 },
        { state: State.END, translationX: -80 },
      ]),
    );
    await act(async () => press(`messages-later-${key}`));
    const menu = await screen.findByTestId("messages-menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((m) => m.props.accessibilityLabel),
    ).toEqual(["10 minutes", "30 minutes", "1 hour"]);
    await act(async () => press("messages-remind-30"));
    expect(useUpNextHidden.getState().hidden[key]).toBeGreaterThanOrEqual(before + 30 * 60_000);
    expect(toast()).toHaveTextContent(/^Reminder in 30 minutes/);
  });

  it("says You're all caught up under the bell once the last row clears, and the tile All caught up", async () => {
    renderPage([OVERDUE], { money: false });
    await waitFor(() => expect(screen.getByTestId("messages-count")).toHaveTextContent("1 new message"));
    await openSheet();
    await act(async () => later(OVERDUE_KEY));
    const zero = screen.getByTestId("messages-zero");
    expect(within(zero).getByText("You're all caught up.")).toBeOnTheScreen();
    expect(screen.getByTestId("messages-bell", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByTestId("messages-undo")).toBeOnTheScreen();
    expect(screen.getByTestId("messages-count")).toHaveTextContent("All caught up");
  });

  it("Show items from, behind the sheet's …, leaves an app's items out once Done keeps the switch; the scrim keeps them as they were", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck")]);
    expect(screen.getByTestId("messages-count")).toHaveTextContent("3 new messages");
    await openSheet();
    await act(async () => press("messages-more"));
    const sheet = screen.getByTestId("messages-show-from");
    expect(within(sheet).getByText("Show items from")).toBeOnTheScreen();
    await act(async () => fireEvent(screen.getByTestId("messages-show-todo"), "valueChange", false));
    // Not yet kept.
    expect(screen.getByTestId("messages-count")).toHaveTextContent("3 new messages");
    await act(async () => press("messages-show-done"));
    expect(screen.queryByTestId("messages-show-from")).toBeNull();
    expect(useUpNextHidden.getState().off).toEqual({ todo: true });
    expect(screen.getByTestId("messages-count")).toHaveTextContent("1 new message");
    expect(screen.getByTestId("messages-tile").props.accessibilityLabel).toBe("1 new message");
    expect(screen.queryByTestId("messages-group-todo")).toBeNull();
    // Back on, from the switch.
    await act(async () => press("messages-more"));
    expect(screen.getByTestId("messages-show-todo").props.value).toBe(false);
    await act(async () => fireEvent(screen.getByTestId("messages-show-todo"), "valueChange", true));
    await act(async () =>
      fireEvent.press(screen.getByTestId("messages-show-from-scrim", { includeHiddenElements: true })),
    );
    expect(useUpNextHidden.getState().off).toEqual({ todo: true });
  });
});

describe("Home's head: the wordmark, Ask AI and the reminders line", () => {
  const connectedTo = (connections: unknown[]) => {
    const before = globalThis.fetch;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes("/api/connections") ? json({ connections, activity: [] }) : before(input, init),
    ) as unknown as typeof fetch;
  };
  const CLAUDE = {
    clientId: "c1",
    name: "Claude",
    host: "claude.ai",
    allows: ["Read your apps", "Add entries"],
    connectedAt: "2026-11-01T00:00:00Z",
    lastUsedAt: null,
  };

  it("puts Ask AI on the wordmark's row: 44 high, radius 12, the soft grey, with a hairline under the row", async () => {
    connectedTo([]);
    renderPage([OVERDUE], { money: false });
    expect(screen.getByTestId("home-wordmark")).toBeOnTheScreen();
    const ask = screen.getByTestId("home-ask-ai");
    expect(ask.props.accessibilityLabel).toBe("Ask AI");
    expect(StyleSheet.flatten(ask.props.style)).toMatchObject({
      height: 44,
      paddingHorizontal: 16,
      borderRadius: 12,
      backgroundColor: SHELF_LIGHT.surface,
    });
    expect(StyleSheet.flatten(within(ask).getByText("Ask AI").props.style)).toMatchObject({
      fontFamily: "Geist-SemiBold",
      fontSize: 16,
      lineHeight: 22,
      color: SHELF_LIGHT.ink,
    });
    expect(screen.queryByTestId("home-ask-ai-dot")).toBeNull();
    expect(StyleSheet.flatten(screen.getByTestId("home-head-line").props.style)).toMatchObject({
      height: 1,
      marginTop: 14,
      backgroundColor: SHELF_LIGHT.line,
    });
  });

  it("Ask AI opens the sheet: Claude to connect in one tap, ChatGPT and other AI apps by link", async () => {
    connectedTo([]);
    renderPage([OVERDUE], { money: false });
    await act(async () => press("home-ask-ai"));
    const sheet = screen.getByTestId("ask-ai-sheet");
    expect(within(sheet).getByRole("header", { name: "Ask AI" })).toBeOnTheScreen();
    expect(within(sheet).getByText("Pick the AI you want to ask.")).toBeOnTheScreen();
    expect(within(screen.getByTestId("ask-ai-claude")).getByText("Connect in one tap")).toBeOnTheScreen();
    expect(within(screen.getByTestId("ask-ai-chatgpt")).getByText("Paste the link in ChatGPT")).toBeOnTheScreen();
    expect(within(screen.getByTestId("ask-ai-other")).getByText("Cursor, VS Code and others")).toBeOnTheScreen();
    const go = screen.getByTestId("ask-ai-claude-go");
    expect(go).toHaveTextContent("Connect");
    expect(StyleSheet.flatten(go.props.style)).toMatchObject({
      height: 36,
      borderRadius: 10,
      backgroundColor: SHELF_LIGHT.surface,
    });
    expect(screen.getByTestId("ask-ai-chatgpt-go")).toHaveTextContent("Copy link");
    expect(screen.queryByTestId("ask-ai-disconnect")).toBeNull();
    // Connect: the same add-connector link Settings opens.
    await act(async () => press("ask-ai-claude-go"));
    expect(mockOpenURL).toHaveBeenCalledWith(expect.stringContaining("https://claude.ai/customize/connectors"));
    expect(screen.queryByTestId("ask-ai-sheet")).toBeNull();
  });

  it("with Claude connected: a green dot before Ask AI, Open in the sheet, and Disconnect Claude", async () => {
    connectedTo([CLAUDE]);
    renderPage([OVERDUE], { money: false });
    await waitFor(() => expect(screen.getByTestId("home-ask-ai-dot")).toBeOnTheScreen());
    expect(screen.getByTestId("home-ask-ai").props.accessibilityLabel).toBe("Ask AI, Claude connected");
    await act(async () => press("home-ask-ai"));
    expect(within(screen.getByTestId("ask-ai-claude")).getByText(/Connected/)).toBeOnTheScreen();
    expect(screen.getByTestId("ask-ai-claude-go")).toHaveTextContent("Open");
    expect(screen.getByTestId("ask-ai-disconnect")).toHaveTextContent("Disconnect Claude");
    await act(async () => press("ask-ai-claude-go"));
    expect(mockOpenURL).toHaveBeenLastCalledWith("https://claude.ai/new");
  });

  it("says You have 6 new reminders today, the count underlined in the link's blue, 22/28", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck"), todo("Book the dentist"), todo("Pay the gym"), RENT]);
    // Overdue, Expenses' plan, three to-dos today and the commitment leaving today: 6.
    const count = await screen.findByTestId("home-reminders-count");
    expect(count).toHaveTextContent("6 new reminders");
    const line = screen.getByTestId("home-reminders-line");
    expect(line).toHaveTextContent("You have6 new reminderstoday");
    expect(line.props.accessibilityLabel).toBe("6 new reminders today, open Notifications");
    expect(StyleSheet.flatten(count.props.style)).toMatchObject({
      fontFamily: "Geist-SemiBold",
      fontSize: 22,
      lineHeight: 28,
      letterSpacing: -0.44,
      color: SHELF_LIGHT.linkInk,
    });
    expect(StyleSheet.flatten(within(line).getByText("You have").props.style)).toMatchObject({
      fontFamily: "Geist-Regular",
      fontSize: 22,
      color: SHELF_LIGHT.ink,
    });
    expect(StyleSheet.flatten(line.props.style)).toMatchObject({ columnGap: 8, flexWrap: "wrap" });
    // 18 under the hairline, in the page's 20 gutter.
    expect(StyleSheet.flatten(screen.getByTestId("home-apps-panel").props.style)).toMatchObject({
      marginTop: 18,
      paddingHorizontal: SHELF.gutter,
    });
    expect(screen.queryByTestId("messages-tile")).toBeNull();
  });

  it("keeps the count's underline under its baseline as Dynamic Type grows the words, to Home's cap", () => {
    const underline = () => StyleSheet.flatten(screen.getByTestId("home-reminders-underline").props.style);
    const count = () => screen.getByTestId("home-reminders-count");
    // Home holds its words to CapTextScale (HomeScreen), as here.
    const { rerender } = render(
      <CapTextScale>
        <RemindersLine count={6} />
      </CapTextScale>,
    );
    const again = () =>
      rerender(
        <CapTextScale>
          <RemindersLine count={6} />
        </CapTextScale>,
      );
    expect(underline()).toMatchObject({ top: REMINDERS_LINE.underlineTop, height: REMINDERS_LINE.underline });
    // xxxLarge: the words and their line are 1.5 times as big, so the baseline is 1.5 times as far down.
    mockFontScale = 1.5;
    again();
    expect(underline().top).toBeCloseTo(REMINDERS_LINE.underlineTop * 1.5);
    // The largest accessibility size: the words stop at twice their size, and so does the underline's place.
    mockFontScale = 3.1;
    again();
    expect(count().props.maxFontSizeMultiplier).toBe(TEXT_SCALE_CAP);
    expect(underline().top).toBeCloseTo(REMINDERS_LINE.underlineTop * TEXT_SCALE_CAP);
    // Smaller text (xSmall) brings it up with the words.
    mockFontScale = 0.82;
    again();
    expect(underline().top).toBeCloseTo(REMINDERS_LINE.underlineTop * 0.82);
  });

  it("says 1 new reminder in the singular, and All caught up in the quieter grey with none", async () => {
    renderPage([OVERDUE], { money: false });
    await waitFor(() => expect(screen.getByTestId("home-reminders-count")).toHaveTextContent("1 new reminder"));
    expect(screen.getByTestId("home-reminders-count")).not.toHaveTextContent("reminders");
    useUpNextHidden.getState().hide(OVERDUE_KEY, 60);
    await waitFor(() => expect(screen.getByTestId("home-reminders-count")).toHaveTextContent("All caught up"));
    const line = screen.getByTestId("home-reminders-line");
    expect(line).toHaveTextContent(/^All caught up$/);
    expect(line.props.accessibilityLabel).toBe("All caught up, open Notifications");
    expect(StyleSheet.flatten(screen.getByTestId("home-reminders-count").props.style).color).toBe(SHELF_LIGHT.ink2);
  });

  it("opens Notifications on Today, from its top, with no day picked", async () => {
    renderPage([OVERDUE], { money: false });
    await screen.findByTestId("home-reminders-line");
    useNotificationsDay.getState().pick("2026-11-20");
    const before = useNotificationsDay.getState().todaySeq;
    await act(async () => press("home-reminders-line"));
    expect(mockNavigate).toHaveBeenCalledWith("/notifications");
    expect(useNotificationsDay.getState()).toMatchObject({ picked: null, todaySeq: before + 1 });
  });

  it("stands two bars on the line while the items are read", () => {
    renderPage([], { money: false, now: false });
    const loading = screen.getByTestId("home-reminders-loading");
    expect(loading).toBeOnTheScreen();
    expect(screen.queryByTestId("home-reminders-line")).toBeNull();
  });
});

describe("the shelf", () => {
  const weekRows = (url: string) =>
    url.includes("/api/collections/c-work/rows")
      ? json({
          rows: [
            { id: "mon", seq: 1, source: "form", data: { what: "Earlier this week", date: "2026-11-10", done: false } },
            { id: "sun", seq: 2, source: "form", data: { what: "Today's", date: "2026-11-15", done: false } },
            { id: "next", seq: 3, source: "form", data: { what: "Next week", date: "2026-11-17", done: false } },
          ],
          nextCursor: null,
        })
      : url.includes("/api/collections/c-personal/rows")
        ? json({
            rows: [{ id: "p", seq: 1, source: "form", data: { what: "Call Mum", date: "2026-11-14", done: false } }],
            nextCursor: null,
          })
        : null;

  it("draws a poster per app in its template's colours: its name pill, its +, its figure; no Open", async () => {
    const before = globalThis.fetch;
    globalThis.fetch = jest.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => weekRows(String(input)) ?? before(input, init),
    ) as unknown as typeof fetch;
    renderPage([], { money: false });
    const expenses = screen.getByTestId("home-poster-finance");
    const todos = screen.getByTestId("home-poster-todo");
    expect(StyleSheet.flatten(expenses.props.style)).toMatchObject({
      width: 209,
      height: 297,
      borderRadius: 20,
      padding: 16,
      backgroundColor: EXPENSES_POSTER.bg,
    });
    expect(StyleSheet.flatten(todos.props.style)).toMatchObject({ backgroundColor: TODO_POSTER.bg });
    // The whole poster is one button, named for the app and its figure; there is no Open.
    expect(expenses.props.accessibilityRole).toBe("button");
    expect(expenses.props.accessibilityLabel).toBe("Open Expenses, RM 12 left today");
    expect(screen.queryByTestId(/^home-poster-open-/)).toBeNull();
    expect(screen.queryByText("Open")).toBeNull();
    // The name on a dark pill, hidden from VoiceOver (the poster names the app).
    const name = within(expenses).getByText("Expenses", { includeHiddenElements: true });
    expect(StyleSheet.flatten(name.props.style)).toMatchObject({
      fontFamily: "Geist-Medium",
      fontSize: 12,
      lineHeight: 16,
      color: EXPENSES_POSTER.chipInk,
    });
    const figure = screen.getByTestId("home-poster-figure-finance");
    expect(figure).toHaveTextContent("RM 12");
    expect(StyleSheet.flatten(figure.props.style)).toMatchObject({
      fontSize: 51,
      lineHeight: 46,
      letterSpacing: -2.04,
      color: EXPENSES_POSTER.ink,
    });
    expect(within(expenses).getByText("left today")).toBeOnTheScreen();
    // Its add: a 36 pt disc on the chip's colour at the top right, named for what it adds.
    const add = screen.getByTestId("home-poster-add-finance");
    expect(add.props.accessibilityLabel).toBe("Add a spend");
    expect(StyleSheet.flatten(add.props.style)).toMatchObject({
      position: "absolute",
      top: 16,
      right: 16,
      width: 36,
      height: 36,
      borderRadius: 18,
    });
    // To-do: Monday 9 to Sunday 15 Nov, both lists, the ones from earlier this week too; never next week's.
    await waitFor(() => expect(screen.getByTestId("home-poster-figure-todo")).toHaveTextContent("3"));
    expect(StyleSheet.flatten(screen.getByTestId("home-poster-figure-todo").props.style).color).toBe(TODO_POSTER.ink);
    expect(within(todos).getByText("this week")).toBeOnTheScreen();
    expect(screen.getByTestId("home-poster-add-todo").props.accessibilityLabel).toBe("Add a to-do");
    // Each poster's words on its fill, and its name pill's.
    for (const p of [EXPENSES_POSTER, TODO_POSTER, BLUE_POSTER]) {
      expect(contrast(p.ink, p.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.chipInk, p.chip)).toBeGreaterThanOrEqual(4.5);
      expect(contrast("#ffffff", p.chip)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("a poster press pushes its app's page; Home's own app page is not opened", () => {
    renderPage([], { money: false });
    fireEvent.press(screen.getByTestId("home-poster-finance"));
    expect(mockPush).toHaveBeenLastCalledWith("/apps/finance");
    expect(useHomeStore.getState()).toMatchObject({ slug: null, appsPage: true });
  });

  it("a long figure is set smaller, and a figure still read is a block on the poster", () => {
    const view = renderPage([], { money: false, now: false });
    expect(screen.getByTestId("home-poster-figure-wait-finance")).toBeOnTheScreen();
    expect(StyleSheet.flatten(screen.getByTestId("home-poster-figure-wait-finance").props.style)).toMatchObject({
      width: 120,
      height: 46,
      borderRadius: 10,
    });
    view.unmount();
    renderPage([], { money: false, cards: [{ ...CARDS[0], figure: "RM 1,204.50" }] });
    expect(screen.getByTestId("home-poster-figure-finance")).toHaveTextContent("RM 1,204");
    expect(StyleSheet.flatten(screen.getByTestId("home-poster-figure-finance").props.style)).toMatchObject({
      fontSize: 34,
      lineHeight: 31,
    });
  });

  it("a template with no poster of its own takes storelah's blue, with no add it cannot make", () => {
    const gym = {
      ...APPS[1],
      id: "a-gym",
      slug: "gym",
      name: "Gym",
      templateSlug: "gym",
      config: null,
      collections: [],
    };
    renderPage([], { money: false, apps: [...APPS, gym] });
    const poster = screen.getByTestId("home-poster-gym");
    expect(StyleSheet.flatten(poster.props.style).backgroundColor).toBe(BLUE_POSTER.bg);
    expect(lookOf("gym").poster).toBe(BLUE_POSTER);
    expect(screen.queryByTestId("home-poster-add-gym")).toBeNull();
    expect(poster.props.accessibilityLabel).toBe("Open Gym");
    const dots = within(screen.getByTestId("home-shelf-dots"));
    expect(dots.getAllByRole("tab").map((t) => t.props.accessibilityLabel)).toEqual([
      "Expenses",
      "To-do",
      "Gym",
      "Templates",
    ]);
  });

  it("has a dot a poster that follows the shelf, and a tap on one moves the shelf", () => {
    renderPage([], { money: false });
    const dot = (i: number) => screen.getByTestId(`home-shelf-dot-${i}`);
    expect(dot(0).props.accessibilityState).toMatchObject({ selected: true });
    // Scrolled until To-do's poster is in the middle of the 393 pt screen.
    act(() =>
      fireEvent.scroll(screen.getByTestId("home-shelf-row"), { nativeEvent: { contentOffset: { x: 149, y: 0 } } }),
    );
    expect(dot(1).props.accessibilityState).toMatchObject({ selected: true });
    expect(dot(0).props.accessibilityState).toMatchObject({ selected: false });
    // The row rests on each poster's middle, held to its ends: the first at the gutter, the next peeking in.
    expect(screen.getByTestId("home-shelf-row").props.snapToOffsets).toEqual([0, 149, 252]);
    act(() => fireEvent.press(dot(2)));
    expect(dot(2).props.accessibilityState).toMatchObject({ selected: true });
    expect(dot(2).props.accessibilityLabel).toBe("Templates");
  });

  it("ends with the Templates tile: the soft grey, Templates over Ready-made apps, a chevron disc, opening Templates", () => {
    renderPage([], { money: false });
    const tile = screen.getByTestId("home-templates-tile");
    expect(tile.props.accessibilityLabel).toBe("Templates, ready-made apps");
    expect(StyleSheet.flatten(tile.props.style)).toMatchObject({
      width: 163,
      height: 297,
      borderRadius: 20,
      paddingTop: 23,
      backgroundColor: SHELF_LIGHT.surface,
    });
    expect(StyleSheet.flatten(tile.props.style).borderWidth).toBeUndefined();
    expect(within(tile).getByText("Templates")).toBeOnTheScreen();
    expect(StyleSheet.flatten(within(tile).getByText("Ready-made apps").props.style)).toMatchObject({
      fontSize: 14,
      lineHeight: 20,
      color: SHELF_LIGHT.ink3,
    });
    expect(screen.queryByTestId("home-add-app")).toBeNull();
    expect(screen.queryByText("Add an app")).toBeNull();
    fireEvent.press(tile);
    expect(mockPush).toHaveBeenLastCalledWith("/templates");
  });

  it("with one app deleted, and with none: the posters left, then only the Templates tile with no line and no dots", () => {
    const view = renderPage([], { money: false, apps: [APPS[0]] });
    expect(screen.getByTestId("home-poster-finance")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-poster-todo")).toBeNull();
    expect(screen.getAllByRole("tab").map((t) => t.props.accessibilityLabel)).toEqual(["Expenses", "Templates"]);
    view.unmount();
    renderPage([], { money: false, now: false, apps: [] });
    expect(screen.getByTestId("home-templates-tile")).toBeOnTheScreen();
    expect(screen.queryByTestId(/^home-poster-/)).toBeNull();
    expect(screen.queryByTestId("home-reminders-line")).toBeNull();
    expect(screen.queryByTestId("home-shelf-dots")).toBeNull();
    expect(screen.queryByText("Recently added")).toBeNull();
  });

  it("Add a to-do (+) opens To-do's add form straight over Home, in To-do's look", async () => {
    renderPage([], { money: false });
    await waitFor(() => expect(screen.getByTestId("home-poster-add-todo")).toBeOnTheScreen());
    await act(async () => press("home-poster-add-todo"));
    expect(screen.getAllByTestId("row-drawer")).toHaveLength(1);
    expect(mockPush).not.toHaveBeenCalled();
    expect(StyleSheet.flatten(screen.getByTestId("row-save").props.style)).toMatchObject({
      backgroundColor: lookOf("todo").paper,
    });
  });

  it("says once that Home did not load, with Try Again, and keeps the posters by name and the tile", async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) =>
      String(input).includes("/api/home/now")
        ? json({ error: "Could not load what's due. Try again." }, 500)
        : json({ rows: [], nextCursor: null }),
    ) as unknown as typeof fetch;
    renderPage([], { money: false, now: false });
    await waitFor(() => expect(screen.getByTestId("home-apps-error")).toBeOnTheScreen());
    expect(screen.getAllByText("Home did not load")).toHaveLength(1);
    expect(within(screen.getByTestId("home-apps-panel")).getByTestId("home-apps-error")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-reminders-line")).toBeNull();
    expect(screen.getByTestId("home-poster-finance")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-poster-figure-finance")).toBeNull();
    expect(screen.getByTestId("home-templates-tile")).toBeOnTheScreen();
  });

  it("says the apps did not load where the reminders line goes, with Try Again, and no block waits on the shelf", async () => {
    let up = false;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (/\/api\/apps$/.test(url))
        return up ? json({ apps: APPS }) : json({ error: "Could not load your apps. Try again." }, 500);
      if (url.includes("/api/home/now")) return json({ day: TODAY, entries: [], cards: CARDS });
      if (url.endsWith("/api/apps/finance")) return json(BUNDLE);
      if (url.endsWith("/api/apps/todo")) return json(TODO_BUNDLE);
      if (url.includes("/money")) return json({}, 404);
      return json({ rows: [], nextCursor: null });
    }) as unknown as typeof fetch;
    // First launch offline, or after a sign-out: no apps kept from before.
    renderPage([], { money: false, now: false, bundle: false, apps: null });
    const error = await screen.findByTestId("home-apps-list-error");
    expect(within(screen.getByTestId("home-apps-panel")).getByText("Your apps did not load")).toBeOnTheScreen();
    expect(screen.getAllByText("Check your connection, then try again.")).toHaveLength(1);
    // Nothing stands in for what is not coming: no reminders line, no poster's block; only the Templates tile, with no
    // dots.
    expect(screen.queryByTestId("home-reminders-line")).toBeNull();
    expect(screen.queryByTestId("home-reminders-loading")).toBeNull();
    expect(screen.queryByTestId("home-shelf-loading", { includeHiddenElements: true })).toBeNull();
    expect(screen.getByTestId("home-templates-tile")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-shelf-dots")).toBeNull();
    expect(screen.queryByText("Home did not load")).toBeNull();
    // Try Again reads them again, and the page fills in.
    up = true;
    await act(async () => fireEvent.press(within(error).getByText("Try Again")));
    await waitFor(() => expect(screen.getByTestId("home-poster-finance")).toBeOnTheScreen());
    expect(screen.queryByTestId("home-apps-list-error")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("home-reminders-line")).toBeOnTheScreen());
  });

  it("while the apps are read the shelf holds one poster's block", () => {
    globalThis.fetch = jest.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    renderPage([], { money: false, now: false, bundle: false, apps: null });
    expect(screen.getByTestId("home-shelf-loading", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByTestId("home-apps-list-error")).toBeNull();
  });

  it("Add a spend waits for Expenses' bundle (the + at half, taking no touch), then opens the add form once", async () => {
    let land: (() => void) | undefined;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/apps/finance")) {
        await new Promise<void>((r) => (land = r));
        return json(BUNDLE);
      }
      return json({ rows: [], nextCursor: null });
    }) as unknown as typeof fetch;
    renderPage([], { money: false, bundle: false });
    // The + at half, taking no touches, while the bundle is on its way.
    expect(screen.queryByTestId("home-poster-add-finance")).toBeNull();
    const waiting = screen.getByTestId("home-poster-add-wait-finance", { includeHiddenElements: true });
    expect(waiting.props.pointerEvents).toBe("none");
    expect(StyleSheet.flatten(waiting.props.style).opacity).toBe(0.5);
    await waitFor(() => expect(land).toBeDefined());
    await act(async () => land?.());
    await waitFor(() => expect(screen.getByTestId("home-poster-add-finance")).toBeOnTheScreen());
    await act(async () => press("home-poster-add-finance"));
    expect(screen.getAllByTestId("row-drawer")).toHaveLength(1);
    expect(within(screen.getByTestId("row-drawer")).getByText("Add a spend")).toBeOnTheScreen();
    // Save in Expenses' own colour, not the Shelf's white.
    expect(StyleSheet.flatten(screen.getByTestId("row-save").props.style)).toMatchObject({
      backgroundColor: lookOf("personal-finance").paper,
    });
    expect(lookOf("personal-finance").paper).not.toBe(APPS_PAGE_LOOK.paper);
  });

  it("Add a spend whose bundle did not load reads it again on a tap, says why it can't, then opens the form", async () => {
    let up = false;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/apps/finance")) {
        if (!up) throw new TypeError("Network request failed");
        return json(BUNDLE);
      }
      return json({ rows: [], nextCursor: null });
    }) as unknown as typeof fetch;
    renderPage([], { money: false, bundle: false });
    await waitFor(() => expect(screen.getByTestId("home-poster-add-finance")).toBeOnTheScreen());
    await act(async () => press("home-poster-add-finance"));
    await waitFor(() => expect(screen.getByText("Check your connection, then try again.")).toBeOnTheScreen());
    expect(screen.queryByTestId("row-drawer")).toBeNull();
    up = true;
    await act(async () => press("home-poster-add-finance"));
    await waitFor(() => expect(screen.getByTestId("row-save")).toBeOnTheScreen());
  });
});

describe("Recently added", () => {
  const at = (hm: string, day = TODAY) => `${day}T${hm}:00+08:00`;
  const row = (id: string, seq: number, createdAt: string, data: Record<string, unknown>) => ({
    id,
    seq,
    source: "form",
    createdAt,
    data,
  });
  const SPENDS = [
    row("e1", 1, at("12:40"), { what: "Chicken rice", amount: 6.7, date: TODAY }),
    row("e2", 2, at("08:10"), { what: "Teh tarik", amount: 2.8, date: TODAY }),
  ];
  const WORK = [
    row("w1", 1, at("12:50"), { what: "Plan the team offsite", date: null, done: false }),
    row("w2", 2, at("09:20"), {
      what: "Email Aisyah the pricing deck",
      date: "2026-11-20",
      time: "17:00",
      done: false,
    }),
    row("w3", 3, at("21:15", "2026-11-14"), { what: "Renew the domain", date: "2026-11-13", done: false }),
  ];
  const PERSONAL = [
    row("p1", 1, at("09:02"), { what: "Buy groceries", date: TODAY, done: false }),
    row("p2", 2, at("08:55"), { what: "Plan the week", date: TODAY, time: "21:00", done: false }),
    row("p3", 3, at("08:15", "2026-11-13"), { what: "Call Mum", date: TODAY, done: true }),
  ];
  const withRows = (more: Record<string, ReturnType<typeof row>[]> = {}) => {
    const before = globalThis.fetch;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const table = /\/api\/collections\/([^/]+)\/rows/.exec(url);
      if (table && url.includes("order=added")) {
        // A second page where the test gives one: the first says there's more.
        const next = more[table[1]];
        if (next && url.includes("cursor=")) return json({ rows: next, nextCursor: null });
        const rows = { "c-exp": SPENDS, "c-work": WORK, "c-personal": PERSONAL }[table[1]] ?? [];
        return json({ rows, nextCursor: next ? "page-2" : null });
      }
      return before(input, init);
    }) as unknown as typeof fetch;
  };

  it("is one list across the apps, newest added first, six rows under its heading: no badge, the app in words", async () => {
    withRows();
    renderPage([], { money: false });
    const heading = await screen.findByTestId("home-recent-heading");
    expect(heading).toHaveTextContent(/^Recently added$/);
    expect(StyleSheet.flatten(heading.props.style)).toMatchObject({
      fontFamily: "Geist-SemiBold",
      fontSize: 22,
      lineHeight: 28,
      letterSpacing: -0.2,
    });
    expect(heading.props.accessibilityRole).toBe("header");
    // Words only: no count, no button.
    expect(screen.queryByTestId("home-recent-all")).toBeNull();
    await waitFor(() => expect(screen.getAllByTestId(/^home-recent-[a-z]\d$/)).toHaveLength(6));
    const rows = screen.getAllByTestId(/^home-recent-[a-z]\d$/);
    expect(rows.map((r) => r.props.testID)).toEqual([
      "home-recent-w1",
      "home-recent-e1",
      "home-recent-w2",
      "home-recent-p1",
      "home-recent-p2",
      "home-recent-e2",
    ]);
    expect(screen.queryByTestId(/-badge$/)).toBeNull();
    // Line 1: the title and the value in grey; line 2: the app and how long ago.
    expect(screen.getByTestId("home-recent-w1-meta")).toHaveTextContent("To-do · 10 minutes ago");
    expect(screen.getByTestId("home-recent-e1-meta")).toHaveTextContent("Expenses · 20 minutes ago");
    expect(screen.getByTestId("home-recent-e2-meta")).toHaveTextContent("Expenses · 4 hours ago");
    expect(screen.getByTestId("home-recent-e1-value")).toHaveTextContent("RM 6.70");
    expect(StyleSheet.flatten(screen.getByTestId("home-recent-e1-value").props.style)).toMatchObject({
      fontFamily: "Geist-Regular",
      fontSize: 14,
      lineHeight: 20,
      color: SHELF_LIGHT.ink2,
    });
    expect(StyleSheet.flatten(screen.getByTestId("home-recent-e1-meta").props.style)).toMatchObject({
      fontSize: 14,
      color: SHELF_LIGHT.ink3,
    });
    // A to-do with no day shows no value; the others when they're due, with no ordinal.
    expect(screen.queryByTestId("home-recent-w1-value")).toBeNull();
    expect(screen.getByTestId("home-recent-w2-value")).toHaveTextContent("Due 20 Nov, 5 pm");
    expect(screen.getByTestId("home-recent-p1-value")).toHaveTextContent("Due today");
    expect(screen.getByTestId("home-recent-p2-value")).toHaveTextContent("Due today, 9 pm");
    expect(screen.getByTestId("home-recent-e1").props.accessibilityLabel).toMatch(
      /^Chicken rice, RM\s6\.70, Expenses, 20 minutes ago$/,
    );
    expect(StyleSheet.flatten(screen.getByTestId("home-recent-e1").props.style)).toMatchObject({
      paddingVertical: 12,
      borderTopWidth: 1,
      borderTopColor: SHELF_LIGHT.line,
    });
    // More to come: two skeleton rows at the list's end.
    expect(screen.getByTestId("home-recent-more")).toBeOnTheScreen();
  });

  it("shows six more once the list's end comes into view: Overdue alone in the late red, Yesterday, a done to-do", async () => {
    withRows();
    const view = renderPage([], { money: false });
    await waitFor(() => expect(screen.getAllByTestId(/^home-recent-[a-z]\d$/)).toHaveLength(6));
    view.rerender(<AppsPage endSeq={1} />);
    await waitFor(() => expect(screen.getAllByTestId(/^home-recent-[a-z]\d$/)).toHaveLength(8));
    expect(screen.getByTestId("home-recent-w3-meta")).toHaveTextContent("To-do · Yesterday");
    expect(screen.getByTestId("home-recent-w3-value")).toHaveTextContent(/^Overdue$/);
    expect(StyleSheet.flatten(screen.getByTestId("home-recent-w3-value").props.style)).toMatchObject({
      fontFamily: "Geist-Medium",
      color: SHELF_LIGHT.lateInk,
    });
    expect(screen.getByTestId("home-recent-p3-meta")).toHaveTextContent("To-do · 2 days ago");
    expect(screen.getByTestId("home-recent-p3-value")).toHaveTextContent("Done");
    // All shown and nothing left to read: no bones at the end.
    expect(screen.queryByTestId("home-recent-more")).toBeNull();
    // These test apps keep no drawer for the table: the entry's own sheet.
    await act(async () => press("home-recent-w3"));
    expect(mockPush).toHaveBeenLastCalledWith("/record/w3?app=todo&table=work");
  });

  it("reads a table's next page once the loaded rows run out", async () => {
    const older = [row("e3", 3, at("07:00", "2026-11-01"), { what: "Nasi lemak", amount: 4.5, date: "2026-11-01" })];
    withRows({ "c-exp": older });
    const view = renderPage([], { money: false });
    await waitFor(() => expect(screen.getAllByTestId(/^home-recent-[a-z]\d$/).length).toBeGreaterThan(0));
    view.rerender(<AppsPage endSeq={1} />);
    await waitFor(() => expect(screen.getByTestId("home-recent-e3")).toBeOnTheScreen());
    expect(screen.getByTestId("home-recent-e3-meta")).toHaveTextContent("Expenses · 1 Nov");
  });

  it("a next page that does not come is asked for once, then Try Again stands where the bones were", async () => {
    const older = [row("e3", 3, at("07:00", "2026-11-01"), { what: "Nasi lemak", amount: 4.5, date: "2026-11-01" })];
    withRows({ "c-exp": older });
    const rows = globalThis.fetch;
    let asked = 0;
    let down = true;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/collections/c-exp/rows") && url.includes("cursor=")) {
        asked += 1;
        if (down) throw new TypeError("Network request failed");
      }
      return rows(input, init);
    }) as unknown as typeof fetch;
    const view = renderPage([], { money: false });
    await waitFor(() => expect(screen.getAllByTestId(/^home-recent-[a-z]\d$/)).toHaveLength(6));
    // Every loaded row shown: the next page is asked for, and does not come.
    view.rerender(<AppsPage endSeq={1} />);
    await waitFor(() => expect(screen.getByTestId("home-recent-more-error")).toBeOnTheScreen());
    expect(screen.getByTestId("home-recent-more-error")).toHaveTextContent(/More did not load/);
    expect(screen.queryByTestId("home-recent-more")).toBeNull();
    // Asked once, not again and again as each try ends.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 150));
    });
    expect(asked).toBe(1);
    // Try Again asks once more; this time it comes, and the older row shows.
    down = false;
    await act(async () => fireEvent.press(within(screen.getByTestId("home-recent-more-error")).getByText("Try Again")));
    await waitFor(() => expect(screen.getByTestId("home-recent-e3")).toBeOnTheScreen());
    expect(asked).toBe(2);
    expect(screen.queryByTestId("home-recent-more-error")).toBeNull();
  });

  it("a row whose app did not load opens its entry's sheet, and the app landing later brings no preview up", async () => {
    withRows();
    const rows = globalThis.fetch;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/apps/finance")) throw new TypeError("Network request failed");
      if (url.endsWith("/api/apps/todo")) return json(TODO_BUNDLE);
      return rows(input, init);
    }) as unknown as typeof fetch;
    // Expenses keeps a drawer for its table, so its rows open their preview, drawn from its bundle.
    const expenses = { ...APPS[0], config: { ...APPS[0].config, data: { expenses: {} } } };
    renderPage([], { money: false, bundle: false, apps: [expenses, APPS[1]] });
    await waitFor(() => expect(screen.getByTestId("home-recent-e1")).toBeOnTheScreen());
    await act(async () => press("home-recent-e1"));
    await waitFor(() => expect(mockPush).toHaveBeenLastCalledWith("/record/e1?app=finance&table=expenses"));
    const preview = () => screen.queryByTestId("row-sheet", { includeHiddenElements: true });
    expect(preview()).toBeNull();
    // The entry's sheet reads the same app; once that read lands, nothing comes up over it.
    await act(async () => {
      client.setQueryData(qk.app("finance"), BUNDLE);
      await new Promise((r) => setTimeout(r, 100));
    });
    expect(preview()).toBeNull();
    expect(mockPush).toHaveBeenCalledTimes(1);
    // The same row with its app read opens its preview, as before.
    await act(async () => press("home-recent-e1"));
    await waitFor(() => expect(preview()).not.toBeNull());
  });

  it("says Nothing yet with no rows at all", async () => {
    renderPage([], { money: false });
    expect(await screen.findByTestId("home-recent-none")).toHaveTextContent("Nothing yet");
    expect(screen.queryByTestId("home-recent-more")).toBeNull();
  });
});

describe("the posters' words", () => {
  it("drops the sen from a money figure", () => {
    expect(wholeRinggit("RM 12.40")).toBe("RM 12");
    expect(wholeRinggit("RM 1,204.99")).toBe("RM 1,204");
    expect(wholeRinggit("RM 21")).toBe("RM 21");
    expect(wholeRinggit("5")).toBe("5");
    expect(wholeRinggit(null)).toBeNull();
  });
});
