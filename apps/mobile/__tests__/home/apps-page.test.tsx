// Home's apps page (features/home/AppsPage.tsx, UpNext.tsx, `poc.html` v70 appsGrid, doFirst): Up next on a grey panel,
// its items in order from Home's lines and the money engine's figures (overdue, Expenses' day and plan, today's to-dos,
// a commitment leaving today), one card at a time with the stack under it; Done ticking a to-do after its tick shows,
// with Undo; Remind me hiding one for a while, with Undo; all clear; then "Apps" over each app in its palette with its
// one action beside the card's own tap, To-do's ticking one at a time, Expenses' opening its add form once its bundle is
// here, in its own look, and the Add card opening the Templates page. A failed read says so once.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { HomeNowResponse } from "@storelah/shared/api/contracts";
import { aina } from "@storelah/shared/templates/expenses-sample";
import { appConfigOf } from "@storelah/shared/templates/spec";
import { TODO_NOTIFY } from "@storelah/shared/templates/todo";

import { AppsPage, APP_CARD, PANEL } from "@/features/home/AppsPage";
import { CARD_MIN, STACK_FOOT, UP_NEXT_MOTION } from "@/features/home/UpNext";
import { FlowToast, useFlowToast } from "@/features/numbers/FlowToast";
import { qk } from "@/lib/api/queries/keys";
import { useUpNextHidden } from "@/store/up-next";
import { PortalScope } from "@/ui/Portal";
import { APPS_PAGE_LOOK, EXPENSES_PALETTE, LookProvider, lookOf, TODO_PALETTE, UP_NEXT_LIGHT } from "@/ui/tokens";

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
    figure: "RM 21",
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

let client: QueryClient;
function renderPage(
  entries: Line[],
  { money = true, now = true, bundle = true }: { money?: boolean; now?: boolean; bundle?: boolean } = {},
) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, gcTime: Infinity } } });
  client.setQueryData(qk.apps, { apps: APPS });
  if (now) client.setQueryData(qk.homeNow, { day: TODAY, entries, cards: CARDS });
  if (money) client.setQueryData(qk.money("finance"), { facts: aina() });
  if (bundle) client.setQueryData(qk.app("finance"), BUNDLE);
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
  useUpNextHidden.setState({ hidden: {} });
  useFlowToast.getState().clear();
});
afterEach(() => {
  globalThis.fetch = before;
  client.clear();
  jest.useRealTimers();
});

const card = () => screen.getByTestId("up-next-card");
const press = (id: string) => fireEvent.press(screen.getByTestId(id));

describe("Up next", () => {
  it("shows what most needs doing first: overdue, Expenses' plan, today's to-dos, then a commitment leaving today", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck"), RENT]);
    const seen: string[][] = [];
    for (let k = 0; k < 4; k++) {
      seen.push([
        card().props.accessibilityLabel,
        screen.getByTestId("up-next-app").props.children,
        screen.getByTestId("up-next-title").props.children,
        screen.getByTestId("up-next-badge").props.children,
      ]);
      await act(async () => press("up-next-next"));
    }
    expect(seen).toEqual([
      ["Up next, 1 of 4", "To-do", "Fix the login bug on Android", "Overdue since 13 Nov"],
      ["Up next, 2 of 4", "Expenses", "RM 118 over plan so far", "Now RM 21 a day"],
      ["Up next, 3 of 4", "To-do", "Review the pricing deck", "Today, 8 pm"],
      ["Up next, 4 of 4", "Expenses", "Rent RM 750", "Leaves today"],
    ]);
    // Round again to the first; ‹ goes back to the last.
    expect(screen.getByTestId("up-next-title")).toHaveTextContent("Fix the login bug on Android");
    await act(async () => press("up-next-prev"));
    expect(screen.getByTestId("up-next-title")).toHaveTextContent("Rent RM 750");
  });

  it("draws the card as the board has it: outline, radius 26, rings, the count over them, its words and late badge", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck"), RENT]);
    expect(StyleSheet.flatten(card().props.style)).toMatchObject({
      minHeight: CARD_MIN,
      borderWidth: 1,
      borderRadius: 26,
      borderColor: UP_NEXT_LIGHT.rim,
      backgroundColor: UP_NEXT_LIGHT.card,
    });
    expect(StyleSheet.flatten(card().props.style).boxShadow).toBeUndefined();
    expect(screen.getByTestId("up-next-count")).toHaveTextContent("1 of 4");
    expect(StyleSheet.flatten(screen.getByTestId("up-next-title").props.style)).toMatchObject({
      fontSize: 22,
      lineHeight: 28,
    });
    expect(screen.getByTestId("up-next-title").props.numberOfLines).toBe(2);
    // Late: the badge keeps its grey, the words in red.
    expect(StyleSheet.flatten(screen.getByTestId("up-next-badge").props.style).color).toBe(UP_NEXT_LIGHT.late);
    // A to-do: Done, Remind me and ‹ ›, each 48 high.
    for (const id of ["up-next-done", "up-next-remind"]) {
      expect(StyleSheet.flatten(screen.getByTestId(id).props.style)).toMatchObject({ height: 48, borderRadius: 16 });
    }
    expect(screen.getByTestId("up-next-prev")).toBeOnTheScreen();
    // Expenses' items have no Done.
    await act(async () => press("up-next-next"));
    expect(screen.queryByTestId("up-next-done")).toBeNull();
    expect(screen.getByTestId("up-next-remind")).toBeOnTheScreen();
  });

  it("stacks a skeleton card under the one shown, one more under that from three, and keeps 18 under the stack", () => {
    renderPage([OVERDUE, todo("Review the pricing deck"), RENT]);
    expect(StyleSheet.flatten(screen.getByTestId("up-next").props.style).paddingBottom).toBe(STACK_FOOT);
    expect(
      StyleSheet.flatten(screen.getByTestId("up-next-under", { includeHiddenElements: true }).props.style),
    ).toMatchObject({
      left: 12,
      right: 12,
      top: 10,
      bottom: 8,
    });
    expect(screen.getByTestId("up-next-third")).toBeOnTheScreen();
    // The panel: grey, its foot 32 round.
    expect(StyleSheet.flatten(screen.getByTestId("home-apps-panel").props.style)).toMatchObject({
      backgroundColor: UP_NEXT_LIGHT.panel,
      borderBottomLeftRadius: PANEL.radius,
      paddingBottom: PANEL.bottom,
    });
  });

  it("opens the item's app from its words", () => {
    renderPage([OVERDUE]);
    press("up-next-open");
    expect(mockPush).toHaveBeenLastCalledWith("/apps/todo");
  });

  it("Done fills its tick and strikes the title, ticks the to-do after its moment, and says Done with Undo", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck")], { money: false });
    // Up next waits for the money app's facts on their way (here, none to read).
    await screen.findByTestId("up-next-done");
    act(() => press("up-next-done"));
    expect(screen.getByTestId("up-next-ticked")).toBeOnTheScreen();
    expect(StyleSheet.flatten(screen.getByTestId("up-next-title").props.style).textDecorationLine).toBe("line-through");
    // A second tap meanwhile does nothing, and nothing is sent until the tick has shown.
    act(() => press("up-next-done"));
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1));
    const patch = calls.find((c) => c.method === "PATCH");
    expect(decodeURIComponent(patch?.url ?? "")).toMatch(/\/api\/records\/Fix the login bug on Android$/);
    // The app's one tick path: the to-do's done, as a tick, to the table its line names (nothing read first).
    expect(patch?.body).toEqual({ data: { done: true }, intent: "tick" });
    expect(calls.some((c) => c.method === "GET" && c.url.includes("/api/records/"))).toBe(false);
    // Its line is off Home at once: the next card is the one shown.
    await waitFor(() => expect(screen.getByTestId("up-next-title")).toHaveTextContent("Review the pricing deck"));
    await waitFor(() => expect(screen.getByTestId("flow-toast")).toHaveTextContent(/^Done/));
    fireEvent.press(screen.getByTestId("flow-toast-undo"));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(2));
    expect(calls.filter((c) => c.method === "PATCH")[1].body).toEqual({ data: { done: false }, intent: "tick" });
  });

  it("Remind me opens 10 minutes, 30 minutes and 1 hour, hides the item that long, and Undo brings it back", async () => {
    renderPage([OVERDUE, todo("Review the pricing deck")], { money: false });
    await screen.findByTestId("up-next-remind");
    act(() => press("up-next-remind"));
    const menu = await screen.findByTestId("up-next-menu");
    expect(menu.props.accessibilityLabel).toBe("Remind me in");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((m) => m.props.accessibilityLabel),
    ).toEqual(["10 minutes", "30 minutes", "1 hour"]);
    const before = Date.now();
    act(() => press("up-next-remind-30"));
    expect(screen.queryByTestId("up-next-menu")).toBeNull();
    const until = useUpNextHidden.getState().hidden["todo:Fix the login bug on Android"];
    expect(until).toBeGreaterThanOrEqual(before + 30 * 60_000);
    expect(screen.getByTestId("up-next-title")).toHaveTextContent("Review the pricing deck");
    expect(screen.getByTestId("flow-toast")).toHaveTextContent(/^Reminder in 30 minutes/);
    act(() => fireEvent.press(screen.getByTestId("flow-toast-undo")));
    expect(useUpNextHidden.getState().hidden).toEqual({});
    await waitFor(() => expect(screen.getByTestId("up-next-count")).toHaveTextContent(/ of 2$/));
  });

  it("says all clear with its picture, a full card's height, when nothing is up next", async () => {
    renderPage([], { money: false });
    const clear = await screen.findByTestId("up-next-clear");
    expect(within(clear).getByText("Today")).toBeOnTheScreen();
    expect(within(clear).getByText("You're clear for today.")).toBeOnTheScreen();
    expect(StyleSheet.flatten(clear.props.style).minHeight).toBe(CARD_MIN);
    expect(screen.getByTestId("empty-art-done", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByTestId("up-next-under")).toBeNull();
  });
});

describe("Apps", () => {
  it("draws each app in its palette, 196 high, with its figure and one action", () => {
    renderPage([todo("Review the pricing deck"), todo("Call Mum", { when: "Today" })], { money: false });
    expect(screen.getByRole("header")).toHaveTextContent("Apps");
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
    expect(within(expenses).getByText("RM 21")).toBeOnTheScreen();
    expect(within(expenses).getByText("left today")).toBeOnTheScreen();
    // Its action lies over the card's foot beside its tap, not in it: a button of its own.
    expect(screen.getByTestId("home-app-action-finance")).toHaveTextContent("Add a spend");
    expect(within(expenses).queryByTestId("home-app-action-finance")).toBeNull();
    expect(StyleSheet.flatten(screen.getByTestId("home-app-action-finance").props.style)).toMatchObject({
      position: "absolute",
      bottom: APP_CARD.padding,
      height: 44,
    });
    // To-do counts today's and ticks the first.
    expect(screen.getByTestId("home-app-figure-todo")).toHaveTextContent("2");
    expect(within(todos).getByText("due today")).toBeOnTheScreen();
    expect(screen.getByTestId("home-app-action-todo").props.accessibilityLabel).toBe(
      "Mark done: Review the pricing deck",
    );
    fireEvent.press(expenses);
    expect(mockPush).toHaveBeenLastCalledWith("/apps/finance");
  });

  it("counts tomorrow's when today has none, and the next date past that", async () => {
    renderPage([todo("Plan the week", { kind: "tomorrow", rule: "tomorrow", when: "Tomorrow" })], { money: false });
    expect(screen.getByTestId("home-app-figure-todo")).toHaveTextContent("1");
    expect(within(screen.getByTestId("home-app-card-todo")).getByText("due tomorrow")).toBeOnTheScreen();
  });

  it("reads each list for the nearest day past tomorrow, never an overdue one", async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/collections/c-work/rows"))
        return json({
          rows: [
            { id: "old", seq: 1, source: "form", data: { what: "Old one", date: "2026-11-10", done: false } },
            {
              id: "dentist",
              seq: 2,
              source: "form",
              data: { what: "Dentist", date: "2026-11-17", time: "15:00", done: false },
            },
          ],
          nextCursor: null,
        });
      return json({ rows: [], nextCursor: null });
    }) as unknown as typeof fetch;
    renderPage([], { money: false });
    await waitFor(() => expect(screen.getByTestId("home-app-figure-todo")).toHaveTextContent("1"));
    const todos = screen.getByTestId("home-app-card-todo");
    expect(within(todos).getByText("due Tue 17")).toBeOnTheScreen();
    expect(screen.getByTestId("home-app-action-todo").props.accessibilityLabel).toBe("Mark done: Dentist");
  });

  it("ticks the nearest day's first to-do from its strip at once, one at a time", async () => {
    const done = new Set<string>();
    let release: (() => void) | undefined;
    const row = (id: string, what: string, time?: string) => ({
      id,
      seq: 1,
      source: "form",
      data: { what, date: "2026-11-17", ...(time ? { time } : {}), done: false },
    });
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (method === "PATCH") {
        await new Promise<void>((r) => (release = r));
        done.add("dentist");
        return json({ ok: true, id: "dentist" });
      }
      if (url.includes("/api/collections/c-work/rows")) {
        const rows = [row("dentist", "Dentist", "15:00"), row("bill", "Pay the bill")];
        return json({ rows: rows.filter((r) => !done.has(r.id)), nextCursor: null });
      }
      if (url.includes("/rows")) return json({ rows: [], nextCursor: null });
      if (url.includes("/api/home/now")) return json(client.getQueryData(qk.homeNow));
      if (/\/api\/apps$/.test(url)) return json({ apps: APPS });
      return json({});
    }) as unknown as typeof fetch;
    renderPage([], { money: false });
    const strip = () => screen.getByTestId("home-app-action-todo");
    await waitFor(() => expect(strip().props.accessibilityLabel).toBe("Mark done: Dentist"));
    await act(async () => press("home-app-action-todo"));
    // Its first leaves at once and the next takes its place; a tap while the first is on its way does nothing.
    await waitFor(() => expect(strip().props.accessibilityLabel).toBe("Mark done: Pay the bill"));
    await act(async () => press("home-app-action-todo"));
    const patches = () => calls.filter((c) => c.method === "PATCH");
    expect(patches()).toHaveLength(1);
    expect(patches()[0].url).toMatch(/\/api\/records\/dentist$/);
    await act(async () => release?.());
    await waitFor(() => expect(screen.getByTestId("flow-toast")).toHaveTextContent(/^Done/));
    expect(strip().props.accessibilityLabel).toBe("Mark done: Pay the bill");
  });

  it("offers Open list when nothing is ahead", async () => {
    renderPage([], { money: false });
    await waitFor(() => expect(screen.getByTestId("home-app-action-todo")).toHaveTextContent("Open list"));
    expect(screen.getByTestId("home-app-figure-todo")).toHaveTextContent("0");
  });

  it("says once that the page did not load, with Try Again, and keeps the Add card", async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) =>
      String(input).includes("/api/home/now")
        ? json({ error: "Could not load what's due. Try again." }, 500)
        : json({}),
    ) as unknown as typeof fetch;
    renderPage([], { money: false, now: false });
    await waitFor(() => expect(screen.getByTestId("home-apps-error")).toBeOnTheScreen());
    expect(screen.getAllByText("Home did not load")).toHaveLength(1);
    expect(within(screen.getByTestId("home-apps-panel")).getByTestId("home-apps-error")).toBeOnTheScreen();
    expect(screen.queryByTestId("up-next-loading")).toBeNull();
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

  it("ends with the Add card, its picture and words, opening the Templates page", () => {
    renderPage([], { money: false });
    const add = screen.getByRole("button", { name: "Add an app" });
    expect(within(add).getByTestId("empty-art-add", { includeHiddenElements: true })).toBeOnTheScreen();
    fireEvent.press(add);
    expect(mockPush).toHaveBeenLastCalledWith("/templates");
  });
});
