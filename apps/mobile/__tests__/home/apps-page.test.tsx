// Home's apps page (features/home/AppsPage.tsx, Messages.tsx, the Templates board's round 44 appsGrid, wBand, w-list):
// Messages on a grey panel, its tile (just "6 new messages", round 45) opening a sheet grouped by app; Done
// ticking a to-do in To-do or clearing an alert, with Undo; Later hiding one for a while, with Undo; the done state;
// "Show items from"; then "Apps" over each app in its palette with its add beside the card's own tap (Expenses' figure
// in whole ringgit, To-do's this week), each add opening its form in its own look, and the Add tile, wide or square by
// the cards' count, opening the Templates page. A failed read says so once.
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

import { addIsSquare, AppsPage, ADD_TILE, APP_CARD, PANEL, wholeRinggit } from "@/features/home/AppsPage";
import { DONE_MS } from "@/features/home/Messages";
import { FlowToast, useFlowToast } from "@/features/numbers/FlowToast";
import { qk } from "@/lib/api/queries/keys";
import { useUpNextHidden } from "@/store/up-next";
import { PortalScope } from "@/ui/Portal";
import {
  APPS_PAGE_LOOK,
  COLORS,
  EXPENSES_PALETTE,
  LookProvider,
  lookOf,
  TODO_PALETTE,
  UP_NEXT_LIGHT,
} from "@/ui/tokens";

import { EXPENSES_V2 } from "../../../../packages/shared/test/expenses-v2";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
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
  fields: [field("what", "text"), field("date", "date"), field("time", "text"), field("done", "boolean")],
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
    config: { engine: { kind: "pay_month_money" }, layout: { home: { entries: { table: "expenses" } } } },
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
    config: { notify: TODO_NOTIFY },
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
  { money = true, now = true, bundle = true }: { money?: boolean; now?: boolean; bundle?: boolean } = {},
) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  client.setQueryData(qk.apps, { apps: APPS });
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
  return render(<AppsPage appCount={2} />, { wrapper });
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
    if (url.includes("/money"))
      return client.getQueryData(qk.money("finance")) ? json({ facts: aina() }) : json({}, 404);
    return json({});
  }) as unknown as typeof fetch;
  useUpNextHidden.setState({ hidden: {}, off: {} });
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
  it("heads the panel with Messages and its … button, then the tile: just the count", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck"), RENT]);
    const title = screen.getByTestId("messages-title");
    expect(title).toHaveTextContent("Messages");
    expect(StyleSheet.flatten(title.props.style)).toMatchObject({
      fontSize: 26,
      lineHeight: 32,
      color: COLORS.ink2,
    });
    expect(screen.getByRole("button", { name: "Show items from" })).toBeOnTheScreen();
    // Overdue, Expenses' plan, today's to-do, the commitment leaving today: 4.
    expect(screen.getByTestId("messages-count")).toHaveTextContent("4 new messages");
    expect(screen.queryByTestId("messages-newest")).toBeNull();
    expect(screen.queryByText("Fix the login bug on Android")).toBeNull();
    expect(screen.getByTestId("messages-glyph")).toBeOnTheScreen();
    const tile = screen.getByTestId("messages-tile");
    expect(tile.props.accessibilityLabel).toBe("4 new messages");
    expect(StyleSheet.flatten(tile.props.style)).toMatchObject({
      borderRadius: 20,
      backgroundColor: UP_NEXT_LIGHT.pill,
    });
    // The panel: grey, its foot 32 round.
    expect(StyleSheet.flatten(screen.getByTestId("home-apps-panel").props.style)).toMatchObject({
      backgroundColor: UP_NEXT_LIGHT.panel,
      borderBottomLeftRadius: PANEL.radius,
      paddingBottom: PANEL.bottom,
    });
  });

  it("says one new message in the singular, and All caught up with a tick at none", async () => {
    renderPage([OVERDUE], { money: false });
    await waitFor(() => expect(screen.getByTestId("messages-count")).toHaveTextContent("1 new message"));
    useUpNextHidden.getState().hide(OVERDUE_KEY, 60);
    await waitFor(() => expect(screen.getByTestId("messages-count")).toHaveTextContent("All caught up"));
    expect(screen.getByTestId("messages-ok")).toBeOnTheScreen();
    expect(screen.queryByTestId("messages-newest")).toBeNull();
  });

  it("opens the sheet grouped by app in the apps' order, each row its status without the app's name, then its title", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck"), RENT]);
    const sheet = await openSheet();
    expect(within(sheet).getByRole("header", { name: "Messages" })).toBeOnTheScreen();
    expect(
      within(sheet)
        .getAllByRole("header")
        .map((h) => h.props.children),
    ).toEqual(["Messages", "Expenses", "To-do"]);
    const meta = (key: string) => screen.getByTestId(`messages-meta-${key}`).props.children;
    expect(meta(PLAN_KEY)).toBe("Plan");
    expect(meta(OVERDUE_KEY)).toBe("Overdue since 13 Nov");
    expect(meta("todo:Review the pricing deck")).toBe("Due today, 8 pm");
    expect(within(screen.getByTestId("messages-group-finance")).getByText("Rent RM 750")).toBeOnTheScreen();
    // Every status in one lighter grey, late ones too (round 45), on the lighter card; the app's name only as the
    // group's title.
    for (const key of [PLAN_KEY, OVERDUE_KEY, "todo:Review the pricing deck"]) {
      expect(StyleSheet.flatten(screen.getByTestId(`messages-meta-${key}`).props.style).color).toBe(UP_NEXT_LIGHT.ink3);
    }
    expect(StyleSheet.flatten(screen.getByTestId("messages-card-todo").props.style).backgroundColor).toBe(
      COLORS.surface,
    );
    expect(contrast(UP_NEXT_LIGHT.ink3, COLORS.surface)).toBeGreaterThanOrEqual(4.5);
    expect(within(screen.getByTestId("messages-group-todo")).getAllByText("To-do")).toHaveLength(1);
    expect(StyleSheet.flatten(screen.getByTestId(`messages-done-${OVERDUE_KEY}`).props.style)).toMatchObject({
      width: 44,
      height: 44,
    });
    // The circle: 24, a 1.5 ring.
    const ring = screen.getByTestId(`messages-done-${OVERDUE_KEY}`).children[0] as unknown as {
      props: { style: unknown };
    };
    expect(StyleSheet.flatten(ring.props.style as never)).toMatchObject({ width: 24, height: 24, borderWidth: 1.5 });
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

  it("Show items from leaves an app's items out once Done keeps the switch, and the scrim keeps them as they were", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck")]);
    expect(screen.getByTestId("messages-count")).toHaveTextContent("3 new messages");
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

describe("Apps", () => {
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

  it("draws each app in its palette, 196 high: Expenses in whole ringgit, To-do this week, each with its add", async () => {
    const before = globalThis.fetch;
    globalThis.fetch = jest.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => weekRows(String(input)) ?? before(input, init),
    ) as unknown as typeof fetch;
    renderPage([], { money: false });
    expect(screen.getByTestId("home-apps-title")).toHaveTextContent("Apps");
    expect(StyleSheet.flatten(screen.getByTestId("home-apps-title").props.style)).toMatchObject({
      fontSize: 26,
      color: COLORS.ink2,
    });
    const expenses = screen.getByTestId("home-app-card-finance");
    const todos = screen.getByTestId("home-app-card-todo");
    expect(StyleSheet.flatten(expenses.props.style)).toMatchObject({
      height: APP_CARD.height,
      borderRadius: 24,
      backgroundColor: EXPENSES_PALETTE.steps[0],
    });
    expect(StyleSheet.flatten(todos.props.style)).toMatchObject({
      backgroundColor: TODO_PALETTE.steps[0],
      experimental_backgroundImage: TODO_PALETTE.shade,
    });
    expect(within(expenses).getByText("RM 12")).toBeOnTheScreen();
    expect(within(expenses).getByText("left today")).toBeOnTheScreen();
    // Its add lies over the card's foot beside its tap, not in it: a button of its own.
    expect(screen.getByTestId("home-app-action-finance")).toHaveTextContent("Add a spend");
    expect(within(expenses).queryByTestId("home-app-action-finance")).toBeNull();
    expect(StyleSheet.flatten(screen.getByTestId("home-app-action-finance").props.style)).toMatchObject({
      position: "absolute",
      bottom: APP_CARD.padding,
      height: 44,
    });
    // To-do: Monday 9 to Sunday 15 Nov, both lists, the ones from earlier this week too; never next week's.
    await waitFor(() => expect(screen.getByTestId("home-app-figure-todo")).toHaveTextContent("3"));
    expect(within(todos).getByText("this week")).toBeOnTheScreen();
    expect(screen.getByTestId("home-app-action-todo")).toHaveTextContent("Add a to-do");
    fireEvent.press(expenses);
    expect(mockPush).toHaveBeenLastCalledWith("/apps/finance");
  });

  it("Add a to-do opens To-do's add form straight over Home, in To-do's look", async () => {
    renderPage([], { money: false });
    await waitFor(() => expect(screen.getByTestId("home-app-action-todo")).toHaveTextContent("Add a to-do"));
    await act(async () => press("home-app-action-todo"));
    expect(screen.getAllByTestId("row-drawer")).toHaveLength(1);
    expect(StyleSheet.flatten(screen.getByTestId("row-save").props.style)).toMatchObject({
      backgroundColor: lookOf("todo").paper,
    });
  });

  it("says once that the page did not load, with Try Again, and keeps the Add tile", async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) =>
      String(input).includes("/api/home/now")
        ? json({ error: "Could not load what's due. Try again." }, 500)
        : json({}),
    ) as unknown as typeof fetch;
    renderPage([], { money: false, now: false });
    await waitFor(() => expect(screen.getByTestId("home-apps-error")).toBeOnTheScreen());
    expect(screen.getAllByText("Home did not load")).toHaveLength(1);
    expect(within(screen.getByTestId("home-apps-panel")).getByTestId("home-apps-error")).toBeOnTheScreen();
    expect(screen.queryByTestId("messages-loading")).toBeNull();
    expect(screen.queryByTestId("home-app-card-finance")).toBeNull();
    expect(screen.getByTestId("home-add-app")).toBeOnTheScreen();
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
    // The strip alone, taking no touches, while the bundle is on its way.
    expect(screen.queryByTestId("home-app-action-finance")).toBeNull();
    await waitFor(() => expect(land).toBeDefined());
    await act(async () => land?.());
    await waitFor(() => expect(screen.getByTestId("home-app-action-finance")).toHaveTextContent("Add a spend"));
    await act(async () => press("home-app-action-finance"));
    expect(screen.getAllByTestId("row-drawer")).toHaveLength(1);
    expect(within(screen.getByTestId("row-drawer")).getByText("Add a spend")).toBeOnTheScreen();
    // Save in Expenses' own colour, not the apps page's white.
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
    await waitFor(() => expect(screen.getByTestId("home-app-action-finance")).toHaveTextContent("Add a spend"));
    await act(async () => press("home-app-action-finance"));
    await waitFor(() => expect(screen.getByText("Check your connection, then try again.")).toBeOnTheScreen());
    expect(screen.queryByTestId("row-drawer")).toBeNull();
    up = true;
    await act(async () => press("home-app-action-finance"));
    await waitFor(() => expect(screen.getByTestId("row-save")).toBeOnTheScreen());
  });

  it("ends with the Add tile: the plus, Add an app over Pick a template, across both columns, opening Templates", () => {
    renderPage([], { money: false });
    const add = screen.getByRole("button", { name: "Add an app" });
    expect(within(add).getByText("Pick a template")).toBeOnTheScreen();
    expect(within(add).getByTestId("home-add-sticker", { includeHiddenElements: true })).toBeOnTheScreen();
    // The colourless plus (round 45), not the puzzle.
    expect(within(add).UNSAFE_getByType(SvgXml).props.xml).toBe(stickerXml("plus"));
    // Two cards: the wide tile under them.
    expect(StyleSheet.flatten(add.props.style)).toMatchObject({ width: "100%", height: ADD_TILE.wide });
    fireEvent.press(add);
    expect(mockPush).toHaveBeenLastCalledWith("/templates");
  });

  it("makes the Add tile the square beside the last card when the cards are odd", async () => {
    renderPage([], { money: false });
    act(() =>
      client.setQueryData(qk.homeNow, { day: TODAY, entries: [], cards: CARDS.slice(0, 1) } as HomeNowResponse),
    );
    await waitFor(() => expect(screen.queryByTestId("home-app-card-todo")).toBeNull());
    const add = screen.getByTestId("home-add-app");
    expect(StyleSheet.flatten(add.props.style)).toMatchObject({ height: APP_CARD.height });
    expect(StyleSheet.flatten(add.props.style).width).not.toBe("100%");
  });
});

describe("the cards' words", () => {
  it("drops the sen from a money figure", () => {
    expect(wholeRinggit("RM 12.40")).toBe("RM 12");
    expect(wholeRinggit("RM 1,204.99")).toBe("RM 1,204");
    expect(wholeRinggit("RM 21")).toBe("RM 21");
    expect(wholeRinggit("5")).toBe("5");
    expect(wholeRinggit(null)).toBeNull();
  });

  it("squares the Add tile beside an odd number of cards", () => {
    expect([0, 1, 2, 3, 4].map(addIsSquare)).toEqual([false, true, false, true, false]);
  });
});
