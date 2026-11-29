// Home's first page, the Shelf (features/home/AppsPage.tsx, Messages.tsx, Shelf.tsx, RecentlyAdded.tsx; the Templates
// board's round 46 and 46b: appsGrid, wBand, w-list, recentHome): the wordmark, then the messages pill ("6 new messages"
// at 32 pt) opening a white sheet, each app's rows under its badge, one line a row; Done ticking a to-do in To-do or
// clearing an alert, with Undo; Later hiding one for a while, with Undo; the done state; "Show items from" in the
// sheet's header; then one poster per app in its template's colours (Expenses' figure in whole ringgit, To-do's this
// week), each with its add opening its form in its own look and "Open" pushing its Home page, and "Add an app" last,
// with a dot a poster; then Recently added across the apps. A failed read says so once.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { SvgXml } from "react-native-svg";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { HomeNowResponse } from "@storelah/shared/api/contracts";
import { stickerXml } from "@storelah/shared/brand/stickers";
import { aina } from "@storelah/shared/templates/expenses-sample";
import { appConfigOf } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC, TODO_NOTIFY } from "@storelah/shared/templates/todo";
import { contrast } from "@storelah/shared/theme/palettes";

import { AppsPage, wholeRinggit } from "@/features/home/AppsPage";
import { SHELF } from "@/features/home/layout";
import { DONE_MS, PILL, TICK } from "@/features/home/Messages";
import { FlowToast, useFlowToast } from "@/features/numbers/FlowToast";
import { qk } from "@/lib/api/queries/keys";
import { useUpNextHidden } from "@/store/up-next";
import { PortalScope } from "@/ui/Portal";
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
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
// An iPhone's 393 pt wide screen: the shelf's rests are measured against it.
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({ width: 393, height: 852, scale: 3, fontScale: 1 }),
}));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: () => ({ state: "ready" }) }));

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

let client: QueryClient;
function renderPage(
  entries: Line[],
  {
    money = true,
    now = true,
    bundle = true,
    apps = APPS,
  }: { money?: boolean; now?: boolean; bundle?: boolean; apps?: unknown[] | null } = {},
) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  // `apps: null`: none kept on the phone, so the page reads them.
  if (apps) client.setQueryData(qk.apps, { apps });
  if (now) client.setQueryData(qk.homeNow, { day: TODAY, entries, cards: CARDS });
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
  return render(<AppsPage />, { wrapper });
}

let calls: { url: string; method: string; body: unknown }[] = [];
let before: typeof fetch;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
beforeEach(() => {
  mockPush.mockClear();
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
  globalThis.fetch = before;
  client.clear();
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

describe("Messages", () => {
  it("is one pill under the wordmark: the count at 32 pt with a 30 pt chevron, 60 tall, the whole pill the button", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck"), RENT]);
    expect(screen.getByTestId("home-wordmark")).toBeOnTheScreen();
    // No section title and no "…" on Home: just the pill.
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
    // The page's 20 gutter, 6 under the header.
    expect(StyleSheet.flatten(screen.getByTestId("home-apps-panel").props.style)).toMatchObject({
      marginTop: 6,
      paddingHorizontal: SHELF.gutter,
    });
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
    expect(badge("finance")).toMatchObject({ height: 24, backgroundColor: EXPENSES_POSTER.bg });
    expect(badge("todo")).toMatchObject({ height: 24, backgroundColor: TODO_POSTER.bg });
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

  it("draws a poster per app in its template's colours: Expenses in whole ringgit, To-do this week, each with its add and Open", async () => {
    const before = globalThis.fetch;
    globalThis.fetch = jest.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => weekRows(String(input)) ?? before(input, init),
    ) as unknown as typeof fetch;
    renderPage([], { money: false });
    expect(screen.queryByTestId("home-apps-title")).toBeNull();
    const expenses = screen.getByTestId("home-poster-finance");
    const todos = screen.getByTestId("home-poster-todo");
    expect(StyleSheet.flatten(expenses.props.style)).toMatchObject({
      width: 284,
      height: 404,
      borderRadius: 38,
      padding: 22,
      backgroundColor: EXPENSES_POSTER.bg,
    });
    expect(StyleSheet.flatten(todos.props.style)).toMatchObject({ backgroundColor: TODO_POSTER.bg });
    expect(within(expenses).getByRole("header", { name: "Expenses" })).toBeOnTheScreen();
    const figure = screen.getByTestId("home-poster-figure-finance");
    expect(figure).toHaveTextContent("RM 12");
    expect(StyleSheet.flatten(figure.props.style)).toMatchObject({ fontSize: 68, color: EXPENSES_POSTER.ink });
    expect(within(expenses).getByText("left today")).toBeOnTheScreen();
    // The add: a white button, its words in the poster's button colour; Open in that colour, white words.
    const add = screen.getByTestId("home-poster-add-finance");
    expect(add).toHaveTextContent("Add a spend");
    expect(StyleSheet.flatten(add.props.style)).toMatchObject({
      height: 52,
      borderRadius: 26,
      backgroundColor: "#ffffff",
    });
    expect(StyleSheet.flatten(within(add).getByText("Add a spend").props.style)).toMatchObject({
      fontSize: 15,
      color: EXPENSES_POSTER.button,
    });
    expect(StyleSheet.flatten(screen.getByTestId("home-poster-open-finance").props.style)).toMatchObject({
      height: 52,
      backgroundColor: EXPENSES_POSTER.button,
    });
    // To-do: Monday 9 to Sunday 15 Nov, both lists, the ones from earlier this week too; never next week's.
    await waitFor(() => expect(screen.getByTestId("home-poster-figure-todo")).toHaveTextContent("3"));
    expect(StyleSheet.flatten(screen.getByTestId("home-poster-figure-todo").props.style).color).toBe(TODO_POSTER.ink);
    expect(within(todos).getByText("this week")).toBeOnTheScreen();
    expect(screen.getByTestId("home-poster-add-todo")).toHaveTextContent("Add a to-do");
    // Each poster's words on its fill, and each badge's.
    for (const p of [EXPENSES_POSTER, TODO_POSTER, BLUE_POSTER]) {
      expect(contrast(p.ink, p.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.chipInk, p.chip)).toBeGreaterThanOrEqual(4.5);
      expect(contrast("#ffffff", p.button)).toBeGreaterThanOrEqual(4.5);
    }
    // "Open" pushes that app's Home page: Home's store goes to it.
    fireEvent.press(screen.getByRole("button", { name: "Open Expenses" }));
    expect(useHomeStore.getState()).toMatchObject({ slug: "finance", appsPage: false });
    expect(mockPush).not.toHaveBeenCalled();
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
    expect(screen.getByRole("button", { name: "Open Gym" })).toBeOnTheScreen();
    const dots = within(screen.getByTestId("home-shelf-dots"));
    expect(dots.getAllByRole("tab").map((t) => t.props.accessibilityLabel)).toEqual([
      "Expenses",
      "To-do",
      "Gym",
      "Add an app",
    ]);
  });

  it("has a dot a poster that follows the shelf, and a tap on one moves the shelf", () => {
    renderPage([], { money: false });
    const dot = (i: number) => screen.getByTestId(`home-shelf-dot-${i}`);
    expect(dot(0).props.accessibilityState).toMatchObject({ selected: true });
    // Scrolled until To-do's poster is in the middle of the 393 pt screen.
    act(() =>
      fireEvent.scroll(screen.getByTestId("home-shelf-row"), { nativeEvent: { contentOffset: { x: 261.5, y: 0 } } }),
    );
    expect(dot(1).props.accessibilityState).toMatchObject({ selected: true });
    expect(dot(0).props.accessibilityState).toMatchObject({ selected: false });
    // The row rests on each poster's middle, held to its ends: the first at the gutter, the next peeking in.
    expect(screen.getByTestId("home-shelf-row").props.snapToOffsets).toEqual([0, 261.5, 459]);
    act(() => fireEvent.press(dot(2)));
    expect(dot(2).props.accessibilityState).toMatchObject({ selected: true });
    expect(dot(2).props.accessibilityLabel).toBe("Add an app");
  });

  it("ends with the Add poster: grey with a dashed edge, the colourless plus over Add an app, opening Templates", () => {
    renderPage([], { money: false });
    const add = screen.getByRole("button", { name: "Add an app" });
    expect(within(add).getByTestId("home-add-sticker", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(within(add).UNSAFE_getByType(SvgXml).props.xml).toBe(stickerXml("plus"));
    expect(within(add).queryByText("Pick a template")).toBeNull();
    expect(StyleSheet.flatten(add.props.style)).toMatchObject({
      width: 220,
      height: 404,
      borderStyle: "dashed",
      borderWidth: 2,
      backgroundColor: SHELF_LIGHT.add,
      borderColor: SHELF_LIGHT.addLine,
    });
    fireEvent.press(add);
    expect(mockPush).toHaveBeenLastCalledWith("/templates");
  });

  it("with one app deleted, and with none: the posters left, then only the Add poster with no pill and no dots", () => {
    const view = renderPage([], { money: false, apps: [APPS[0]] });
    expect(screen.getByTestId("home-poster-finance")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-poster-todo")).toBeNull();
    expect(screen.getAllByRole("tab").map((t) => t.props.accessibilityLabel)).toEqual(["Expenses", "Add an app"]);
    view.unmount();
    renderPage([], { money: false, now: false, apps: [] });
    expect(screen.getByRole("button", { name: "Add an app" })).toBeOnTheScreen();
    expect(screen.queryByTestId(/^home-poster-/)).toBeNull();
    expect(screen.queryByTestId("messages")).toBeNull();
    expect(screen.queryByTestId("home-shelf-dots")).toBeNull();
    expect(screen.queryByText("Recently added")).toBeNull();
  });

  it("Add a to-do opens To-do's add form straight over Home, in To-do's look", async () => {
    renderPage([], { money: false });
    await waitFor(() => expect(screen.getByTestId("home-poster-add-todo")).toHaveTextContent("Add a to-do"));
    await act(async () => press("home-poster-add-todo"));
    expect(screen.getAllByTestId("row-drawer")).toHaveLength(1);
    expect(StyleSheet.flatten(screen.getByTestId("row-save").props.style)).toMatchObject({
      backgroundColor: lookOf("todo").paper,
    });
  });

  it("says once that Home did not load, with Try Again, and keeps the posters by name and the Add poster", async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) =>
      String(input).includes("/api/home/now")
        ? json({ error: "Could not load what's due. Try again." }, 500)
        : json({ rows: [], nextCursor: null }),
    ) as unknown as typeof fetch;
    renderPage([], { money: false, now: false });
    await waitFor(() => expect(screen.getByTestId("home-apps-error")).toBeOnTheScreen());
    expect(screen.getAllByText("Home did not load")).toHaveLength(1);
    expect(within(screen.getByTestId("home-apps-panel")).getByTestId("home-apps-error")).toBeOnTheScreen();
    expect(screen.queryByTestId("messages-tile")).toBeNull();
    expect(screen.getByTestId("home-poster-finance")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-poster-figure-finance")).toBeNull();
    expect(screen.getByTestId("home-add-app")).toBeOnTheScreen();
  });

  it("says the apps did not load where the pill goes, with Try Again, and no block waits on the shelf", async () => {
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
    // Nothing stands in for what is not coming: no pill, no poster's block; only the Add poster, with no dots.
    expect(screen.queryByTestId("messages")).toBeNull();
    expect(screen.queryByTestId("home-shelf-loading", { includeHiddenElements: true })).toBeNull();
    expect(screen.getByTestId("home-add-app")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-shelf-dots")).toBeNull();
    expect(screen.queryByText("Home did not load")).toBeNull();
    // Try Again reads them again, and the page fills in.
    up = true;
    await act(async () => fireEvent.press(within(error).getByText("Try Again")));
    await waitFor(() => expect(screen.getByTestId("home-poster-finance")).toBeOnTheScreen());
    expect(screen.queryByTestId("home-apps-list-error")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("messages-tile")).toBeOnTheScreen());
  });

  it("while the apps are read the shelf holds one poster's block", () => {
    globalThis.fetch = jest.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    renderPage([], { money: false, now: false, bundle: false, apps: null });
    expect(screen.getByTestId("home-shelf-loading", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByTestId("home-apps-list-error")).toBeNull();
  });

  it("Add a spend waits for Expenses' bundle, then opens the add form once, in Expenses' look", async () => {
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
    // The button's place alone, taking no touches, while the bundle is on its way.
    expect(screen.queryByTestId("home-poster-add-finance")).toBeNull();
    await waitFor(() => expect(land).toBeDefined());
    await act(async () => land?.());
    await waitFor(() => expect(screen.getByTestId("home-poster-add-finance")).toHaveTextContent("Add a spend"));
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
    await waitFor(() => expect(screen.getByTestId("home-poster-add-finance")).toHaveTextContent("Add a spend"));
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
    row("w1", 1, at("09:31"), { what: "Plan the team offsite", date: null, done: false }),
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
  const withRows = (totals: Record<string, number> = { "c-exp": 45, "c-work": 15, "c-personal": 12 }) => {
    const before = globalThis.fetch;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const table = /\/api\/collections\/([^/]+)\/(rows|summary)/.exec(url);
      if (table?.[2] === "summary")
        return json({ total: totals[table[1]] ?? 0, pending: [], today: { rows: [], sum: null } });
      if (table && url.includes("order=added")) {
        const rows = { "c-exp": SPENDS, "c-work": WORK, "c-personal": PERSONAL }[table[1]] ?? [];
        return json({ rows, nextCursor: null });
      }
      return before(input, init);
    }) as unknown as typeof fetch;
  };

  it("is one list across the apps, newest added first, six rows under a header that counts them all", async () => {
    withRows();
    renderPage([], { money: false });
    const all = await screen.findByTestId("home-recent-all");
    await waitFor(() => expect(all).toHaveTextContent("Recently added · 72"));
    expect(all.props.accessibilityLabel).toBe("Recently added, all 72");
    const rows = screen.getAllByTestId(/^home-recent-[a-z]\d$/);
    expect(rows.map((r) => r.props.testID)).toEqual([
      "home-recent-e1",
      "home-recent-w1",
      "home-recent-w2",
      "home-recent-p1",
      "home-recent-p2",
      "home-recent-e2",
    ]);
    // Line 1: the app's badge in its poster's colours, the title, the value; line 2: when it was added, day first.
    const badge = (id: string) => screen.getByTestId(`home-recent-${id}-badge`);
    expect(badge("e1")).toHaveTextContent("Expenses");
    expect(StyleSheet.flatten(badge("e1").props.style)).toMatchObject({
      height: 24,
      borderRadius: 12,
      backgroundColor: EXPENSES_POSTER.bg,
    });
    expect(StyleSheet.flatten(badge("w1").props.style).backgroundColor).toBe(TODO_POSTER.bg);
    expect(StyleSheet.flatten(within(badge("w1")).getByText("To-do").props.style).color).toBe(TODO_POSTER.ink);
    expect(screen.getByTestId("home-recent-e1-value")).toHaveTextContent("RM 6.70");
    expect(screen.getByTestId("home-recent-e1-added")).toHaveTextContent("Added today, 12:40 pm");
    // A to-do with no day shows no value; the others when they're due.
    expect(screen.queryByTestId("home-recent-w1-value")).toBeNull();
    expect(screen.getByTestId("home-recent-w2-value")).toHaveTextContent("Due 20th Nov, 5 pm");
    expect(screen.getByTestId("home-recent-p1-value")).toHaveTextContent("Due today");
    expect(screen.getByTestId("home-recent-p2-value")).toHaveTextContent("Due today, 9 pm");
    expect(StyleSheet.flatten(screen.getByTestId("home-recent-e1-added").props.style).color).toBe(SHELF_LIGHT.ink3);
    expect(screen.getByTestId("home-recent-e1").props.accessibilityLabel).toMatch(
      /^Expenses, Chicken rice, RM\s6\.70, Added today, 12:40 pm$/,
    );
  });

  it("opens the full list in a sheet, with the older rows' days, and a row opens its entry", async () => {
    withRows();
    renderPage([], { money: false });
    await waitFor(() => expect(screen.getByTestId("home-recent-all")).toHaveTextContent("Recently added · 72"));
    await act(async () => press("home-recent-all"));
    const sheet = screen.getByTestId("home-recent-sheet");
    expect(within(sheet).getByRole("header", { name: "Recently added" })).toBeOnTheScreen();
    expect(within(sheet).getAllByTestId(/^home-recent-sheet-[a-z]\d$/)).toHaveLength(8);
    expect(screen.getByTestId("home-recent-sheet-w3-added")).toHaveTextContent("Added yesterday, 9:15 pm");
    expect(screen.getByTestId("home-recent-sheet-w3-value")).toHaveTextContent("Overdue, 13th Nov");
    expect(screen.getByTestId("home-recent-sheet-p3-added")).toHaveTextContent("Added last Friday, 8:15 am");
    expect(screen.getByTestId("home-recent-sheet-p3-value")).toHaveTextContent("Done");
    // No hairline over the sheet's first row; one over every row on Home.
    expect(StyleSheet.flatten(screen.getByTestId("home-recent-sheet-e1").props.style).borderTopWidth).toBeUndefined();
    expect(StyleSheet.flatten(screen.getByTestId("home-recent-e1").props.style).borderTopWidth).toBe(1);
    // These test apps keep no drawer for the table: the entry's own sheet.
    await act(async () => press("home-recent-sheet-w3"));
    expect(mockPush).toHaveBeenLastCalledWith("/record/w3?app=todo&table=work");
    expect(screen.queryByTestId("home-recent-sheet")).toBeNull();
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

  it("says Nothing yet under a header that opens nothing, with no rows at all", async () => {
    renderPage([], { money: false });
    expect(await screen.findByTestId("home-recent-none")).toHaveTextContent("Nothing yet");
    expect(screen.getByTestId("home-recent-all")).toBeDisabled();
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
