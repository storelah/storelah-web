// Home's first page, the Shelf (features/home/AppsPage.tsx, ProfileButton.tsx, RemindersLine.tsx, Shelf.tsx,
// RecentlyAdded.tsx; the Templates board's v88): the wordmark with the profile button on its row, opening Settings; the
// reminders line ("You have 6 new reminders today") opening Notifications on Today; one poster per app in its
// template's colours (Expenses' figure in whole ringgit, To-do's this week), the whole poster opening the app's page and
// its "+" opening its add form in its own look; the Templates tile last, with a dot a poster; then Recently added across
// the apps, six rows and six more.
// A failed read says so once. Done on the reminders is Notifications' (__tests__/notifications).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Linking, StyleSheet, Text } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { HomeNowResponse } from "@storelah/shared/api/contracts";
import { aina } from "@storelah/shared/templates/expenses-sample";
import { appConfigOf } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC, TODO_NOTIFY } from "@storelah/shared/templates/todo";
import { contrast } from "@storelah/shared/theme/palettes";

import { AppsPage } from "@/features/home/AppsPage";
import { SET_UP_SLUG } from "@/features/home/set-up";
import { endTour, startTour } from "@/features/onboarding/store";
import { RecentLine } from "@/features/home/RecentlyAdded";
import { REMINDERS_LINE, RemindersLine } from "@/features/home/RemindersLine";
import { SHELF } from "@/features/home/layout";
import { useNotificationsDay } from "@/store/notifications-day";
import { FlowToast, useFlowToast } from "@/features/numbers/FlowToast";
import { NAME_MAX } from "@/features/structure/IdentityEditor";
import { qk } from "@/lib/api/queries/keys";
import { useUpNextHidden } from "@/store/up-next";
import { PortalScope } from "@/ui/Portal";
import { CapTextScale, TEXT_SCALE_CAP } from "@/ui/Text";
import { useHomeStore } from "@/store/home";
import {
  APPS_PAGE_LOOK,
  BLUE_POSTER,
  COLORS,
  EXPENSES_POSTER,
  LookProvider,
  lookOf,
  SHELF_LIGHT,
  TODO_POSTER,
} from "@/ui/tokens";

import { EXPENSES_V2 } from "../../../../packages/shared/test/expenses-v2";

const mockPush = jest.fn();
const mockNavigate = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, navigate: mockNavigate }),
  usePathname: () => "/apps",
  // The posters register where a capture lands while Home is focused (BinTarget).
  useFocusEffect: function useFocusEffect(effect: () => void | (() => void)) {
    const { useEffect } = jest.requireActual<typeof import("react")>("react");
    useEffect(() => effect(), [effect]);
  },
}));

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
    figure: "RM 12",
    caption: "spent today",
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

/** What renderPage draws: Home's page. */
const Page: (props: { endSeq?: number }) => ReactNode = AppsPage;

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
/** A Recently added row's second line as read: its badge's words, then how long ago. */
const meta = (id: string) =>
  within(screen.getByTestId(`home-recent-${id}-meta`))
    .UNSAFE_getAllByType(Text)
    .map((t) => [t.props.children].flat().join(""));
const OVERDUE_KEY = "todo:Fix the login bug on Android";

describe("Home's head: the wordmark, the profile button and the reminders line", () => {
  const signedIn = (user: { name: string; email: string; image: string | null }) => {
    const before = globalThis.fetch;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      /\/api\/me$/.test(String(input))
        ? json({ user: { id: "u1", role: "user", ...user }, usage: [], readOnly: false })
        : before(input, init),
    ) as unknown as typeof fetch;
  };

  it("puts the profile button on the wordmark's row: a 44 pt circle on the soft grey, with no hairline under the row", async () => {
    renderPage([OVERDUE], { money: false });
    expect(screen.getByTestId("home-wordmark")).toBeOnTheScreen();
    const profile = screen.getByTestId("home-profile");
    expect(profile.props.accessibilityLabel).toBe("Settings");
    expect(StyleSheet.flatten(profile.props.style)).toMatchObject({
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: SHELF_LIGHT.surface,
    });
    expect(screen.queryByTestId("home-ask-ai")).toBeNull();
    // Board v103 (round 79): the hairline under the row is gone.
    expect(screen.queryByTestId("home-head-line")).toBeNull();
  });

  it("opens Settings", async () => {
    renderPage([OVERDUE], { money: false });
    await act(async () => press("home-profile"));
    expect(mockPush).toHaveBeenLastCalledWith("/settings");
  });

  it("shows who is signed in: their picture, else their first initial", async () => {
    signedIn({ name: "aina", email: "aina@example.com", image: null });
    renderPage([OVERDUE], { money: false });
    const initial = await screen.findByTestId("home-profile-initial");
    expect(initial).toHaveTextContent("A");
    expect(screen.getByTestId("home-profile").props.accessibilityLabel).toBe("Settings, signed in as aina");
    expect(screen.queryByTestId("home-profile-image")).toBeNull();
  });

  it("uses the email when the name is blank (Sign in with Apple can leave it so)", async () => {
    signedIn({ name: " ", email: "zara@example.com", image: null });
    renderPage([OVERDUE], { money: false });
    expect(await screen.findByTestId("home-profile-initial")).toHaveTextContent("Z");
    expect(screen.getByTestId("home-profile").props.accessibilityLabel).toBe("Settings, signed in as zara@example.com");
  });

  it("shows the person's picture when they have one", async () => {
    signedIn({ name: "Aina", email: "aina@example.com", image: "https://example.com/aina.png" });
    renderPage([OVERDUE], { money: false });
    expect(await screen.findByTestId("home-profile-image")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-profile-initial")).toBeNull();
  });

  it("says You have 6 new reminders today, the count in ink underlined in the brand's blue, 22/28", async () => {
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
      color: SHELF_LIGHT.ink,
    });
    // Board v103: 2 thick, 4 under the baseline, in the brand's blue.
    expect(REMINDERS_LINE).toMatchObject({ underline: 2, underlineOffset: 4 });
    expect(StyleSheet.flatten(screen.getByTestId("home-reminders-underline").props.style)).toMatchObject({
      height: 2,
      backgroundColor: COLORS.brand,
    });
    expect(StyleSheet.flatten(within(line).getByText("You have").props.style)).toMatchObject({
      fontFamily: "Geist-Regular",
      fontSize: 22,
      color: SHELF_LIGHT.ink,
    });
    expect(StyleSheet.flatten(line.props.style)).toMatchObject({ columnGap: 8, flexWrap: "wrap" });
    // 22 under the wordmark's row, in the page's 20 gutter.
    expect(StyleSheet.flatten(screen.getByTestId("home-apps-panel").props.style)).toMatchObject({
      marginTop: 22,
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
    useUpNextHidden.getState().clearToday(OVERDUE_KEY);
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
    expect(expenses.props.accessibilityLabel).toBe("Open Expenses, RM 12 spent today");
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
    // Its whole 66 line, 10 given back above and below, so iOS never cuts its tops (it takes the board's 46).
    expect(StyleSheet.flatten(figure.props.style)).toMatchObject({
      fontSize: 51,
      lineHeight: 66,
      marginVertical: -10,
      letterSpacing: -2.04,
      color: EXPENSES_POSTER.ink,
    });
    expect(within(expenses).getByText("spent today")).toBeOnTheScreen();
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
    // Board round 84: the sen stay, "RM 9.50 spent today", seven characters set smaller.
    renderPage([], { money: false, cards: [{ ...CARDS[0], figure: "RM 9.50" }] });
    expect(screen.getByTestId("home-poster-figure-finance")).toHaveTextContent("RM 9.50");
    expect(screen.getByTestId("home-poster-finance").props.accessibilityLabel).toBe(
      "Open Expenses, RM 9.50 spent today",
    );
    expect(StyleSheet.flatten(screen.getByTestId("home-poster-figure-finance").props.style)).toMatchObject({
      fontSize: 34,
      lineHeight: 44,
      marginVertical: -6.5,
    });
  });

  it("writes the poster's figure in the app's own currency, with its cents (rounds 64 and 84)", () => {
    renderPage([], { money: false, cards: [{ ...CARDS[0], figure: "S$21.40" }] });
    expect(screen.getByTestId("home-poster-figure-finance")).toHaveTextContent("S$21.40");
    expect(screen.getByTestId("home-poster-figure-finance")).not.toHaveTextContent("RM");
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

  it("with one app deleted, and with none: the posters left, then Expenses' Set up poster and the tile, no line", () => {
    const view = renderPage([], { money: false, apps: [APPS[0]] });
    expect(screen.getByTestId("home-poster-finance")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-poster-todo")).toBeNull();
    expect(screen.getAllByRole("tab").map((t) => t.props.accessibilityLabel)).toEqual(["Expenses", "Templates"]);
    view.unmount();
    renderPage([], { money: false, now: false, apps: [] });
    expect(screen.getByTestId("home-templates-tile")).toBeOnTheScreen();
    // No app: only Expenses' Set up poster (round 93) before the tile.
    expect(screen.getAllByTestId(/^home-poster-/).map((p) => p.props.testID)).toEqual(["home-poster-setup"]);
    expect(screen.queryByTestId("home-reminders-line")).toBeNull();
    expect(screen.getAllByRole("tab").map((t) => t.props.accessibilityLabel)).toEqual(["Expenses", "Templates"]);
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
  /** The tables searched on the server, and for what. */
  let searches: string[] = [];
  const withRows = (more: Record<string, ReturnType<typeof row>[]> = {}) => {
    searches = [];
    const before = globalThis.fetch;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const table = /\/api\/collections\/([^/]+)\/rows/.exec(url);
      if (table && url.includes("order=added")) {
        // A second page where the test gives one: the first says there's more.
        const next = more[table[1]];
        if (next && url.includes("cursor=")) return json({ rows: next, nextCursor: null });
        const all = { "c-exp": SPENDS, "c-work": WORK, "c-personal": PERSONAL }[table[1]] ?? [];
        // The server's search: every row of the table whose words hold `q` (here, its title).
        const q = new URL(url, "https://x").searchParams.get("q")?.toLowerCase();
        const rows = q ? all.filter((r) => String(r.data.what).toLowerCase().includes(q)) : all;
        if (q) searches.push(`${table[1]}:${q}`);
        return json({ rows, nextCursor: next && !q ? "page-2" : null });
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
    // Line 1: the title and the value in grey; line 2: the app's badge, the timer and how long ago (round 83).
    expect(meta("w1")).toEqual(["To-do", "10 minutes ago"]);
    expect(meta("e1")).toEqual(["Expenses", "20 minutes ago"]);
    expect(meta("e2")).toEqual(["Expenses", "4 hours ago"]);
    expect(screen.getByTestId("home-recent-e1-value")).toHaveTextContent("RM 6.70");
    expect(StyleSheet.flatten(screen.getByTestId("home-recent-e1-value").props.style)).toMatchObject({
      fontFamily: "Geist-Regular",
      fontSize: 14,
      lineHeight: 20,
      color: SHELF_LIGHT.ink2,
    });
    // Line 2: 4 under line 1, at least the badge's 24, the badge 8 before the time, all on the badge's middle.
    const line2 = screen.getByTestId("home-recent-e1-meta");
    expect(StyleSheet.flatten(line2.props.style)).toMatchObject({
      marginTop: 4,
      minHeight: 24,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    });
    // The app's badge, Notifications' own: its app's colour, 24 high, 4 by 8 in, 4 corners.
    expect(StyleSheet.flatten(screen.getByTestId("home-recent-e1-badge").props.style)).toMatchObject({
      minHeight: 24,
      paddingVertical: 4,
      paddingHorizontal: 8,
      borderRadius: 4,
      backgroundColor: EXPENSES_POSTER.badge.fill,
    });
    expect(screen.getByTestId("home-recent-w1-badge")).toHaveStyle({ backgroundColor: TODO_POSTER.badge.fill });
    expect(StyleSheet.flatten(within(line2).getByText("20 minutes ago").props.style)).toMatchObject({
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
    // No line over the first row (board v103), 12 under the 44 pt heading row.
    expect(StyleSheet.flatten(screen.getByTestId("home-recent-w1").props.style)).toMatchObject({ borderTopWidth: 0 });
    expect(StyleSheet.flatten(screen.getByTestId("home-recent-head").props.style)).toMatchObject({
      minHeight: 44,
      paddingBottom: 12,
    });
    // More to come: two skeleton rows at the list's end.
    expect(screen.getByTestId("home-recent-more")).toBeOnTheScreen();
  });

  it("lets a long app name give way to the time on line 2, its badge's words ending in an ellipsis", () => {
    // The longest name an app may have: at a large text size its badge would push the time off the row.
    const name = "A".repeat(NAME_MAX);
    render(
      <RecentLine
        row={{
          id: "x",
          appSlug: "x",
          appName: name,
          templateSlug: null,
          table: "t",
          title: "Teh tarik",
          right: "",
          late: false,
          ago: "10 minutes ago",
        }}
        ink={SHELF_LIGHT}
        onOpen={() => {}}
        testID="long"
      />,
    );
    // The badge shrinks and grows taller with larger words (a least height, not a height); the time keeps its width.
    const badge = StyleSheet.flatten(screen.getByTestId("long-badge").props.style);
    expect(badge).toMatchObject({ flexShrink: 1, minWidth: 0, minHeight: 24 });
    expect(badge.height).toBeUndefined();
    expect(screen.getByText(name).props.numberOfLines).toBe(1);
    expect(screen.getByText(name).props.ellipsizeMode ?? "tail").toBe("tail");
    expect(StyleSheet.flatten(screen.getByTestId("long-when").props.style)).toMatchObject({ flexShrink: 0 });
    expect(within(screen.getByTestId("long-when")).getByText("10 minutes ago")).toBeOnTheScreen();
  });

  it("ends its heading row in a 44 pt round search button that drops a field down and searches every row (board v103)", async () => {
    withRows();
    renderPage([], { money: false });
    await waitFor(() => expect(screen.getAllByTestId(/^home-recent-[a-z]\d$/)).toHaveLength(6));
    const button = screen.getByTestId("home-recent-search-button");
    expect(button.props.accessibilityLabel).toBe("Search recently added");
    expect(button.props.accessibilityState).toMatchObject({ expanded: false });
    expect(StyleSheet.flatten(button.props.style)).toMatchObject({ width: 44, height: 44, borderRadius: 22 });
    expect(screen.queryByTestId("home-recent-search")).toBeNull();
    fireEvent.press(button);
    const field = screen.getByTestId("home-recent-search");
    expect(field.props.placeholder).toBe("Search");
    expect(screen.getByTestId("home-recent-search-button").props.accessibilityState).toMatchObject({ expanded: true });
    // The app's name finds every row of its tables, read whole; the other tables are searched on the server.
    fireEvent.changeText(field, "expenses");
    await waitFor(() =>
      expect(screen.getAllByTestId(/^home-recent-[a-z]\d$/).map((r) => r.props.testID)).toEqual([
        "home-recent-e1",
        "home-recent-e2",
      ]),
    );
    expect(searches).toEqual(expect.arrayContaining(["c-work:expenses", "c-personal:expenses"]));
    expect(searches.some((s) => s.startsWith("c-exp:"))).toBe(false);
    // Every row of every table, not only those loaded: the server finds them, newest added first.
    fireEvent.changeText(screen.getByTestId("home-recent-search"), "plan");
    await waitFor(() =>
      expect(screen.getAllByTestId(/^home-recent-[a-z]\d$/).map((r) => r.props.testID)).toEqual([
        "home-recent-w1",
        "home-recent-p2",
      ]),
    );
    expect(searches).toEqual(expect.arrayContaining(["c-exp:plan", "c-work:plan", "c-personal:plan"]));
    // Nothing found: the empty state, with Clear search (no plus), which empties the field and keeps the keyboard.
    fireEvent.changeText(screen.getByTestId("home-recent-search"), "kopi");
    const none = await screen.findByTestId("home-recent-no-results");
    expect(screen.getByTestId("home-recent-no-results-title")).toHaveTextContent("No matches for “kopi”");
    expect(within(none).getByTestId("home-recent-no-results-action").props.accessibilityLabel).toBe("Clear search");
    expect(within(none).queryByTestId("home-recent-no-results-art", { includeHiddenElements: true })).not.toBeNull();
    fireEvent.press(screen.getByTestId("home-recent-no-results-action"));
    expect(screen.getByTestId("home-recent-search").props.value).toBe("");
    await waitFor(() => expect(screen.getAllByTestId(/^home-recent-[a-z]\d$/)).toHaveLength(6));
    // Tapped again: it folds up and is cleared.
    fireEvent.changeText(screen.getByTestId("home-recent-search"), "rice");
    fireEvent.press(screen.getByTestId("home-recent-search-button"));
    await waitFor(() => expect(screen.queryByTestId("home-recent-search")).toBeNull());
    expect(screen.getAllByTestId(/^home-recent-[a-z]\d$/)).toHaveLength(6);
  });

  it("shows six more once the list's end comes into view: Overdue alone in the late red, Yesterday, a done to-do", async () => {
    withRows();
    const view = renderPage([], { money: false });
    await waitFor(() => expect(screen.getAllByTestId(/^home-recent-[a-z]\d$/)).toHaveLength(6));
    view.rerender(<AppsPage endSeq={1} />);
    await waitFor(() => expect(screen.getAllByTestId(/^home-recent-[a-z]\d$/)).toHaveLength(8));
    expect(meta("w3")).toEqual(["To-do", "Yesterday"]);
    expect(screen.getByTestId("home-recent-w3-value")).toHaveTextContent(/^Overdue$/);
    expect(StyleSheet.flatten(screen.getByTestId("home-recent-w3-value").props.style)).toMatchObject({
      fontFamily: "Geist-Medium",
      color: SHELF_LIGHT.lateInk,
    });
    expect(meta("p3")).toEqual(["To-do", "2 days ago"]);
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
    expect(meta("e3")).toEqual(["Expenses", "1 Nov"]);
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

  it("says Nothing added yet with no rows at all, in the empty state with no action", async () => {
    renderPage([], { money: false });
    expect(await screen.findByTestId("home-recent-none-title")).toHaveTextContent("Nothing added yet");
    expect(screen.queryByTestId("home-recent-none-action")).toBeNull();
    expect(screen.queryByTestId("home-recent-more")).toBeNull();
  });
});

describe("Expenses' Set up poster (round 93: a new account starts with To-do)", () => {
  const TODO_ONLY = [APPS[1]];
  // Expenses' template as GET /api/templates/personal-finance gives it, read while the poster shows: its setup starts
  // at "salary".
  beforeEach(() => {
    const read = globalThis.fetch;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      /\/api\/templates\/personal-finance$/.test(String(input))
        ? json({
            template: { slug: "personal-finance", name: "Expenses", spec: EXPENSES_V2 },
            yours: null,
            warnings: [],
          })
        : read(input, init),
    ) as unknown as typeof fetch;
  });
  afterEach(() => endTour());

  it('leads the shelf while the account has no Expenses: its poster, "Set up" and no +, one of the dots', () => {
    renderPage([], { money: false, apps: TODO_ONLY });
    const row = screen.getByTestId("home-shelf-row");
    const posters = within(row).getAllByTestId(/^home-poster-(setup|todo)$/);
    expect(posters.map((p) => p.props.testID)).toEqual(["home-poster-setup", "home-poster-todo"]);
    const setUp = screen.getByTestId("home-poster-setup");
    expect(StyleSheet.flatten(setUp.props.style)).toMatchObject({
      width: SHELF.poster,
      height: SHELF.height,
      borderRadius: SHELF.radius,
      backgroundColor: EXPENSES_POSTER.bg,
    });
    expect(within(setUp).getByText("Set up")).toBeOnTheScreen();
    // Its name on the pill, which VoiceOver skips (the poster's button names it).
    expect(within(setUp).getByText("Expenses", { includeHiddenElements: true })).toBeTruthy();
    // Its figure in the poster's ink at the figure's size, and no label under it.
    expect(StyleSheet.flatten(within(setUp).getByText("Set up").props.style)).toMatchObject({
      color: EXPENSES_POSTER.ink,
      fontSize: 51,
    });
    expect(within(setUp).queryByText(/spent|left|this week/)).toBeNull();
    expect(screen.queryByTestId(/^home-poster-add-(wait-)?setup/)).toBeNull();
    expect(setUp.props.accessibilityLabel).toBe("Set up Expenses");
    expect(setUp.props.accessibilityHint).toBe("Opens its setup");
    expect(screen.getAllByRole("tab").map((t) => t.props.accessibilityLabel)).toEqual([
      "Expenses",
      "To-do",
      "Templates",
    ]);
  });

  it("absent once the account has Expenses, while the apps are read, and when they failed to load", async () => {
    const view = renderPage([], { money: false });
    expect(screen.queryByTestId("home-poster-setup")).toBeNull();
    view.unmount();
    // Read, never kept: no Set up poster flashes before the apps are here.
    globalThis.fetch = jest.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    const reading = renderPage([], { money: false, apps: null });
    expect(screen.getByTestId("home-shelf-loading", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByTestId("home-poster-setup")).toBeNull();
    reading.unmount();
    globalThis.fetch = jest.fn(async () => json({ error: "down" }, 500)) as unknown as typeof fetch;
    renderPage([], { money: false, now: false, apps: null });
    await waitFor(() => expect(screen.getByTestId("home-apps-list-error")).toBeOnTheScreen());
    expect(screen.queryByTestId("home-poster-setup")).toBeNull();
  });

  it("a tap opens Expenses' setup at its first step, as its template page's Use this template does", async () => {
    renderPage([], { money: false, apps: TODO_ONLY });
    await waitFor(() => expect(client.getQueryData(qk.template("personal-finance"))).toBeDefined());
    fireEvent.press(screen.getByTestId("home-poster-setup"));
    expect(mockPush).toHaveBeenLastCalledWith("/setup/personal-finance/salary");
  });

  it("during the first-open tour a tap does nothing; a glide finds its poster past it, and it", async () => {
    renderPage([], { money: false, apps: TODO_ONLY });
    await waitFor(() => expect(client.getQueryData(qk.template("personal-finance"))).toBeDefined());
    startTour({ lines: [] });
    fireEvent.press(screen.getByTestId("home-poster-setup"));
    expect(mockPush).not.toHaveBeenCalled();
    // A glide to an app goes past the Set up poster to the app's own; the tour's glide to the Set up poster reaches it.
    act(() => useHomeStore.getState().landOn("todo"));
    await waitFor(() =>
      expect(screen.getByTestId("home-shelf-dot-1").props.accessibilityState).toMatchObject({ selected: true }),
    );
    act(() => useHomeStore.getState().landOn(SET_UP_SLUG));
    await waitFor(() =>
      expect(screen.getByTestId("home-shelf-dot-0").props.accessibilityState).toMatchObject({ selected: true }),
    );
  });
});
