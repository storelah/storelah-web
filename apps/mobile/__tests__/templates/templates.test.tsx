import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { previewOverview } from "@storelah/shared/templates/preview-overview";
import { EXPENSES_V2 } from "@storelah/shared/templates/expenses";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";
import type { TemplateSpec } from "@storelah/shared/templates/spec";

import { Gallery } from "@/features/templates/Gallery";
import type { Template } from "@/features/templates/preview";
import { TemplateDetail } from "@/features/templates/TemplateDetail";
import { TemplatePreview } from "@/features/templates/TemplatePreview";
import { useSession } from "@/lib/auth/session";
import { useHomeStore } from "@/store/home";
import { setAppearance } from "@/ui/appearance";
import { THEME, ThemeInkProvider } from "@/ui/tokens";

// Every template Storelah has seeded (the test-only agent/tests/fixtures/templates.ts, whose web imports are type-only):
// real specs that use every Overview component, as the old apps people still have do. Required, not imported, so the
// app's type-check does not follow the web's "@/" paths.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ALL_TEMPLATES: DEFAULT_TEMPLATES } = require("../../../../agent/tests/fixtures/templates") as {
  ALL_TEMPLATES: {
    slug: string;
    name: string;
    description: string;
    goodFor: string;
    story?: string;
    examples?: string[];
    spec: TemplateSpec;
  }[];
};

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: jest.fn(() => ({ state: "ready" })) }));
const mockPush = jest.fn();
const mockDismissTo = jest.fn();
jest.mock("expo-router", () => {
  const Stack = () => null;
  const Screen = () => null;
  Stack.Screen = Screen;
  return {
    Stack,
    useRouter: () => ({ push: mockPush, dismissTo: mockDismissTo }),
  };
});

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const calls = () =>
  fetchMock.mock.calls.map(
    ([url, init]) =>
      `${(init as RequestInit | undefined)?.method ?? "GET"} ${String(url).replace(/^https?:\/\/[^/]+/, "")}`,
  );

const HIDDEN = { includeHiddenElements: true };
const TODAY = "2026-10-15";
const ISO = "2026-10-01T00:00:00Z";

function template(over: Partial<Template> = {}): Template {
  const seeded = DEFAULT_TEMPLATES[0];
  return {
    slug: seeded.slug,
    name: seeded.name,
    description: "Track it",
    goodFor: "People who track",
    story: "",
    examples: [],
    category: "health",
    starter: false,
    color: null,
    icon: null,
    iconColor: null,
    authorName: "Storelah",
    isDefault: true,
    isMine: false,
    status: "published",
    adoptCount: 12,
    collections: seeded.spec.collections.length,
    components: seeded.spec.components.length,
    componentTypes: [],
    createdAt: ISO,
    updatedAt: ISO,
    publishedAt: ISO,
    spec: seeded.spec,
    ...over,
  };
}

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };

let client: QueryClient;
function show(node: ReactNode) {
  // No garbage-collection timers (Infinity schedules none), so a finished mutation does not keep jest alive.
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  return render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <QueryClientProvider client={client}>
        <ThemeInkProvider>{node}</ThemeInkProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  mockPush.mockClear();
  mockDismissTo.mockClear();
  (useSession as jest.Mock).mockReturnValue({ state: "ready" });
});
afterEach(() => {
  client?.clear();
  act(() => setAppearance("system"));
});

describe("preview from the shared preview-data", () => {
  it.each(DEFAULT_TEMPLATES.map((t) => [t.slug, t.spec] as const))(
    "%s draws every Overview card through its native view, none as a problem",
    (_slug, spec) => {
      const cards = previewOverview(spec, TODAY);
      expect(cards.length).toBeGreaterThan(0);
      show(<TemplatePreview spec={spec} today={TODAY} />);
      expect(screen.getByTestId("template-preview")).toBeOnTheScreen();
      for (const card of cards) expect(screen.getByTestId(`bento-tile-${card.comp.id}`, HIDDEN)).toBeTruthy();
      expect(screen.queryByRole("alert", HIDDEN)).toBeNull();
    },
  );

  it("draws a thumb only once its frame is measured, scaled to it and hidden from assistive tech", () => {
    const { spec } = DEFAULT_TEMPLATES[0];
    show(<TemplatePreview spec={spec} today={TODAY} variant="thumb" />);
    const thumb = screen.getByTestId("template-thumb", HIDDEN);
    expect(thumb.props.accessibilityElementsHidden).toBe(true);
    expect(thumb.props.pointerEvents).toBe("none");
    expect(screen.queryByTestId("bento", HIDDEN)).toBeNull();
    fireEvent(thumb, "layout", { nativeEvent: { layout: { width: 380, height: 237, x: 0, y: 0 } } });
    expect(screen.getByTestId("bento", HIDDEN)).toBeTruthy();
    expect(screen.queryByRole("alert", HIDDEN)).toBeNull();
  });
});

describe("gallery", () => {
  const gym = template({
    slug: "exercise",
    name: "Exercise",
    description: "Workouts and personal bests",
    adoptCount: 14,
  });
  const todos = template({ slug: "todo-list", name: "To-dos", description: "Tasks by due date", adoptCount: 1 });
  const booth = template({
    slug: "personal-finance",
    name: "Finance",
    description: "Spending against a budget",
    adoptCount: 0,
  });
  // A default left out of the gallery, and someone else's published template.
  const hidden = template({ slug: "habit-tracker", name: "Habit tracker" });
  const community = template({ slug: "budget", name: "Budget", isDefault: false, authorName: "Ada" });
  const mine = template({
    slug: "mine",
    name: "My gym",
    status: "draft",
    isMine: true,
    isDefault: false,
    authorName: "Ada",
  });

  it("says what a template is and lists only Expenses, its card with its name, line and uses", async () => {
    fetchMock.mockResolvedValue(json(200, { templates: [community, hidden, booth, todos, gym], mine: [] }));
    show(<Gallery />);
    expect(screen.getByTestId("templates-loading", HIDDEN)).toBeTruthy();
    await screen.findByText("Finance");
    expect(calls()).toEqual(["GET /api/templates?detail=1"]);
    expect(screen.getByText("Ready-made apps from Storelah.")).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^template-card-/).map((n) => n.props.testID)).toEqual([
      "template-card-personal-finance",
    ]);
    // The templates Storelah no longer lists, and someone else's, are left out even when an old server sends them.
    for (const name of ["Habit tracker", "Budget", "Exercise", "To-dos"]) expect(screen.queryByText(name)).toBeNull();
    // Name, one small line, then the meta row: Storelah's avatar, its name and the verified badge, then the uses.
    expect(screen.getByText("Spending against a budget")).toBeOnTheScreen();
    expect(screen.getByText("New")).toBeOnTheScreen();
    expect(screen.getAllByTestId("storelah-mark", HIDDEN)).toHaveLength(1);
    expect(screen.getAllByText("Storelah", HIDDEN)).toHaveLength(1);
    expect(screen.getAllByTestId("verified-badge", HIDDEN)).toHaveLength(1);
    expect(screen.getAllByLabelText("Verified", HIDDEN)).toHaveLength(1);
    expect(screen.getByTestId("template-card-personal-finance").props.accessibilityLabel).toBe(
      "Finance, Spending against a budget, by Storelah, verified, New",
    );
    expect(screen.queryByText(/Adopted|Stores /)).toBeNull();
    // One card needs no category chips; with nothing of the reader's own there is no "Yours" either.
    expect(screen.queryByTestId("template-chips")).toBeNull();
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    fireEvent.press(screen.getByTestId("template-card-personal-finance"));
    expect(mockPush).toHaveBeenCalledWith("/templates/personal-finance");
  });

  it("opens on Yours when asked, switches back to All, and falls back to All for an old category link", async () => {
    // A fresh response per read: the gallery is drawn twice.
    fetchMock.mockImplementation(async () => json(200, { templates: [booth, todos], mine: [mine] }));
    const first = show(<Gallery initialCategory="yours" />);
    await screen.findByText("My gym");
    expect(screen.getByText("Draft")).toBeOnTheScreen();
    // Someone's own template is credited to them by name and initial, never with Storelah's avatar or the badge.
    expect(screen.getByText("Ada", HIDDEN)).toBeOnTheScreen();
    expect(screen.getByText("A", HIDDEN)).toBeOnTheScreen();
    // One letter in a fixed circle: it does not grow with Dynamic Type.
    expect(screen.getByTestId("author-initial", HIDDEN).props.allowFontScaling).toBe(false);
    expect(screen.queryByText("Storelah", HIDDEN)).toBeNull();
    expect(screen.queryAllByTestId("storelah-mark", HIDDEN)).toHaveLength(0);
    expect(screen.queryAllByTestId("verified-badge", HIDDEN)).toHaveLength(0);
    expect(screen.queryByText("Finance")).toBeNull();
    fireEvent.press(screen.getByTestId("chip-all"));
    await screen.findByText("Finance");
    expect(screen.queryByText("My gym")).toBeNull();
    first.unmount();
    show(<Gallery initialCategory="health" />);
    await screen.findByText("Finance");
    expect(screen.queryByText("To-dos")).toBeNull();
    expect(screen.queryByTestId("chip-health")).toBeNull();
  });

  it("leaves an empty description out of a card's label", async () => {
    const plain = template({ slug: "personal-finance", name: "Expenses", description: "", adoptCount: 32 });
    fetchMock.mockResolvedValue(json(200, { templates: [plain], mine: [] }));
    show(<Gallery />);
    await screen.findByText("Expenses");
    expect(screen.getByTestId("template-card-personal-finance").props.accessibilityLabel).toBe(
      "Expenses, by Storelah, verified, New",
    );
  });

  it("says when the gallery could not load and tries again", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    show(<Gallery />);
    await screen.findByText("Templates did not load");
    fetchMock.mockResolvedValue(json(200, { templates: [booth], mine: [] }));
    fireEvent.press(screen.getByText("Try Again"));
    await screen.findByText("Finance");
  });
});

describe("template page and actions", () => {
  const open = (t: Template, warnings: string[] = [], yours: { slug: string; name: string } | null = null) => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const path = String(url).replace(/^https?:\/\/[^/]+/, "");
      if (path === `/api/templates/${t.slug}` && (init?.method ?? "GET") === "GET")
        return json(200, { template: t, warnings, yours });
      if (path.endsWith("/adopt")) return json(200, { slug: "gym-2", name: t.name });
      return json(200, { templates: [], mine: [] });
    });
    show(<TemplateDetail slug={t.slug} onMissing={jest.fn()} />);
  };

  it("tells its story with things to say, and makes an app from it in one tap, with no Customise", async () => {
    // Storelah's Gym as the seed writes it: its own story and examples.
    const seeded = DEFAULT_TEMPLATES.find((d) => d.slug === "exercise")!;
    const t = template({
      slug: seeded.slug,
      name: seeded.name,
      description: seeded.description,
      goodFor: seeded.goodFor,
      story: seeded.story,
      examples: seeded.examples,
      spec: seeded.spec,
    });
    open(t);
    await screen.findByText("Storelah · New");
    expect(screen.getByText(seeded.story!)).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Say it like this" })).toBeOnTheScreen();
    expect(screen.getByText("“Squat 3x8 at 80”")).toBeOnTheScreen();
    expect(screen.getByText("“Treadmill 20 minutes”")).toBeOnTheScreen();
    expect(within(screen.getByTestId("template-examples")).getAllByText(/^“.+”$/)).toHaveLength(
      seeded.examples!.length,
    );
    // The story says what the description and the good-for line would: neither is shown, nor what it stores or shows.
    expect(screen.queryByText(seeded.description)).toBeNull();
    expect(screen.queryByText(seeded.goodFor)).toBeNull();
    for (const gone of ["Good for", "What you'll store", "What you'll see"])
      expect(screen.queryByText(gone)).toBeNull();
    expect(screen.getByText("Shown with sample entries")).toBeOnTheScreen();
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    // Use Template is the one action: no Customise (Build is gone), nothing of an author's.
    for (const gone of ["template-customise", "template-publish", "template-unpublish", "template-delete"])
      expect(screen.queryByTestId(gone)).toBeNull();
    expect(screen.queryByText(/Customise/)).toBeNull();
    fireEvent.press(screen.getByTestId("template-adopt"));
    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledWith("/apps/gym-2"));
    expect(calls()).toContain(`POST /api/templates/${t.slug}/adopt`);
  });

  it("offers Use this template on Expenses, and Open Expenses once it is set up, which opens theirs", async () => {
    const expenses = template({ slug: "personal-finance", name: "Expenses", spec: EXPENSES_V2, adoptCount: 40 });
    open(expenses);
    await screen.findByTestId("template-use");
    // The design's byline, not the stored count.
    expect(screen.getByText("Storelah · New")).toBeOnTheScreen();
    expect(screen.queryByText(/uses?$/)).toBeNull();
    client.clear();

    open(expenses, [], { slug: "expenses", name: "Expenses" });
    await screen.findByTestId("template-open");
    expect(screen.getByText("Open Expenses")).toBeOnTheScreen();
    expect(screen.queryByTestId("template-use")).toBeNull();
    // Home left on an app's Home page (a capture decided for it): the app's page opens over the Shelf all the same.
    act(() => useHomeStore.getState().select("todo"));
    fireEvent.press(screen.getByTestId("template-open"));
    expect(mockDismissTo).toHaveBeenCalledTimes(1);
    expect(mockDismissTo).toHaveBeenCalledWith("/apps/expenses");
    expect(useHomeStore.getState().appsPage).toBe(true);
  });

  it("offers Use this template on To-do, which makes it as it is and opens its app page, or the one made meanwhile", async () => {
    const todo = template({ slug: "todo", name: "To-do", spec: TO_DO_SPEC });
    open(todo);
    await screen.findByTestId("template-use");
    expect(screen.getByText("Storelah · New")).toBeOnTheScreen();
    expect(screen.getByTestId("template-phone")).toBeOnTheScreen();
    act(() => useHomeStore.getState().select("expenses"));
    fireEvent.press(screen.getByTestId("template-use"));
    // To-do's app page over the Shelf (its README: "lands on To-do's app page"; `poc.html` td-use), not its Home page.
    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledWith("/apps/gym-2"));
    expect(mockDismissTo).toHaveBeenCalledTimes(1);
    expect(calls()).toContain("POST /api/templates/todo/adopt");
    expect(useHomeStore.getState().appsPage).toBe(true);
    client.clear();
    mockDismissTo.mockClear();

    // One To-do each: the server says one was made meanwhile (409), and that one opens.
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const path = String(url).replace(/^https?:\/\/[^/]+/, "");
      if (path.endsWith("/adopt")) return json(409, { error: "You already have To-do.", slug: "todo" });
      const yours = calls().some((c) => c.endsWith("/adopt")) ? { slug: "todo", name: "To-do" } : null;
      if (path === "/api/templates/todo" && (init?.method ?? "GET") === "GET")
        return json(200, { template: todo, warnings: [], yours });
      return json(200, { templates: [], mine: [] });
    });
    fetchMock.mockClear();
    act(() => useHomeStore.getState().select("expenses"));
    show(<TemplateDetail slug="todo" onMissing={jest.fn()} />);
    fireEvent.press(await screen.findByTestId("template-use"));
    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledWith("/apps/todo"));
    expect(useHomeStore.getState().appsPage).toBe(true);
  });

  it("tells anyone's template by its good-for line, with nothing to say", async () => {
    const t = template({ slug: "budget", isDefault: false, authorName: "Ada", adoptCount: 3 });
    open(t);
    await screen.findByText("Ada · New");
    // The good-for line is the paragraph, the description the line under the byline.
    expect(within(screen.getByTestId("template-story")).getByText("People who track")).toBeOnTheScreen();
    expect(screen.getByText("Track it")).toBeOnTheScreen();
    expect(screen.queryByText("Say it like this")).toBeNull();
    expect(screen.queryByTestId("template-examples")).toBeNull();
  });

  it("tells a template with no good-for line by its description, said once", async () => {
    open(template({ slug: "plain", isDefault: false, authorName: "Ada", adoptCount: 3, goodFor: "" }));
    await screen.findByText("Ada · New");
    expect(screen.getAllByText("Track it")).toHaveLength(1);
    expect(within(screen.getByTestId("template-story")).getByText("Track it")).toBeOnTheScreen();
    expect(screen.queryByText("Say it like this")).toBeNull();
  });

  it("shows every reason the server gave when an action fails, and keeps the buttons", async () => {
    const t = template();
    open(t);
    await screen.findByTestId("template-adopt");
    fetchMock.mockResolvedValueOnce(json(400, { error: "No tables", errors: ["No tables", "No cards"] }));
    fireEvent.press(screen.getByTestId("template-adopt"));
    await screen.findByText(/^No tables\s+No cards$/);
    expect(mockDismissTo).not.toHaveBeenCalled();
    expect(screen.getByTestId("template-adopt")).toBeOnTheScreen();
  });

  it("offers no actions to a read-only session", async () => {
    (useSession as jest.Mock).mockReturnValue({ state: "readOnly" });
    open(template());
    await screen.findByText("Storelah · New");
    expect(screen.queryByTestId("template-adopt")).toBeNull();
    expect(screen.queryByTestId("template-customise")).toBeNull();
  });

  // Dark mode (Settings › Appearance): Storelah's template page in the scheme's colours (board v103 SCREENS.template in
  // dark: the page, the title in ink, "Storelah · New" in ink-2, the hairlines, "Say it like this" in ink-3).
  it.each(["light", "dark"] as const)("draws Storelah's template page in %s", async (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    open(template({ slug: "personal-finance", name: "Expenses", spec: EXPENSES_V2, examples: ["Nasi lemak 8.50"] }));
    await screen.findByTestId("template-use");
    expect(StyleSheet.flatten(screen.getByTestId("template-screen").props.style).backgroundColor).toBe(t.ink.bg);
    expect(screen.getByRole("header", { name: "Expenses" })).toHaveStyle({ color: t.ink.ink });
    expect(screen.getByText("Storelah · New")).toHaveStyle({ color: t.ink.ink2 });
    expect(screen.getByText("Say it like this")).toHaveStyle({ color: t.secondaryText });
    expect(StyleSheet.flatten(screen.getByTestId("template-story").props.style).borderColor).toBe(t.ink.line);
    expect(StyleSheet.flatten(screen.getByTestId("template-phone").props.style).backgroundColor).toBe(t.frame);
  });

  it("says when the template is gone and offers the gallery", async () => {
    const onMissing = jest.fn();
    fetchMock.mockResolvedValue(json(404, { error: "Not found" }));
    show(<TemplateDetail slug="gone" onMissing={onMissing} />);
    await screen.findByText("This template is not available");
    fireEvent.press(screen.getByText("See Templates"));
    expect(onMissing).toHaveBeenCalled();
  });
});
