import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";

import { addFormsFor, DataTables, forgetPickedTables, landed } from "@/features/app/DataTables";
import type { AppBundle } from "@/lib/api/queries/apps";
import { countLine } from "@/renderer/DataTable";
import { formFields } from "@/renderer/views/form";
import { setAppearance } from "@/ui/appearance";
import { THEME, ThemeInkProvider } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));

notifyManager.setNotifyFunction((fn) => act(fn));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const ISO = "2026-10-01T00:00:00Z";
const C1 = "11111111-1111-4111-8111-111111111111";
const R1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const R2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C2 = "22222222-2222-4222-8222-222222222222";

const field = (key: string, label: string, type: string, options: unknown, position: number) => ({
  id: `f-${key}`,
  key,
  label,
  type,
  options,
  required: false,
  description: "",
  position,
});

function makeBundle(components: AppBundle["components"] = []): AppBundle {
  return {
    app: {
      id: "app-1",
      slug: "gym",
      name: "Gym",
      description: "",
      color: null,
      themed: false,
      icon: null,
      iconColor: null,
      createdAt: ISO,
    },
    collections: [
      {
        id: C1,
        appId: "app-1",
        key: "sets",
        label: "Sets",
        description: "",
        dateFieldKey: "day",
        position: 0,
        recordCount: 2,
        createdAt: ISO,
        fields: [
          field("lift", "Lift", "text", null, 0),
          field("kg", "Weight", "number", { unit: "kg" }, 1),
          field("day", "Day", "date", { defaultNow: true }, 2),
        ],
      },
    ],
    components,
    theme: { name: null, chart: [], tokens: {} },
    views: ["overview", "data", "recordings", "structure"],
    today: "2026-10-16",
  } as unknown as AppBundle;
}

const ROWS = {
  rows: [
    { id: R1, seq: 2, data: { lift: "Squat", kg: 100, day: "2026-10-15" }, source: "voice" },
    { id: R2, seq: 1, data: { lift: "Bench", kg: 80, day: "2026-10-14" }, source: "form" },
  ],
  nextCursor: null,
};

type Route = (path: string, init: RequestInit) => Response | undefined;
let routes: Route[] = [];
const sent: { path: string; method: string; body: unknown }[] = [];

beforeEach(() => {
  mockPush.mockClear();
  forgetPickedTables();
  routes = [];
  sent.length = 0;
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, "");
    const method = init.method ?? "GET";
    sent.push({ path, method, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    for (const r of routes) {
      const res = r(path, init);
      if (res) return res;
    }
    if (path === `/api/collections/${C1}/rows`) return json(200, ROWS);
    if (path === `/api/collections/${C1}/summary`) return json(200, { total: 2, pending: [] });
    return json(500, { error: `unexpected ${method} ${path}` });
  });
});

let client: QueryClient;
afterEach(() => client?.clear());

function show(bundle = makeBundle(), table?: string) {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ThemeInkProvider>
        <DataTables bundle={bundle} table={table} />
      </ThemeInkProvider>
    </QueryClientProvider>,
  );
}

const posts = (path: string) => sent.filter((s) => s.method === "POST" && s.path === path);

/** The gym app with a second table, Runs, and its rows served. */
function twoTables() {
  const bundle = makeBundle();
  bundle.collections = [
    ...bundle.collections,
    { ...bundle.collections[0], id: C2, key: "runs", label: "Runs", position: 1, recordCount: 1 },
  ];
  routes.push((p) =>
    p === `/api/collections/${C2}/rows`
      ? json(200, {
          rows: [{ id: R2, seq: 1, data: { lift: "5 km", kg: 0, day: "2026-10-15" }, source: "form" }],
          nextCursor: null,
        })
      : p === `/api/collections/${C2}/summary`
        ? json(200, { total: 1, pending: [] })
        : undefined,
  );
  return bundle;
}

describe("Data", () => {
  it("draws the table as a grid: the ID gutter, the identifying column pinned, every field a column under its type hint", async () => {
    show();
    await screen.findByText("Squat");
    // Column names alone (the unit is in the cells), each after its type hint.
    expect(screen.getByText("Lift")).toBeTruthy();
    expect(screen.getByText("Weight")).toBeTruthy();
    expect(screen.getByText("Day")).toBeTruthy();
    expect(screen.getByText("T", { includeHiddenElements: true })).toBeTruthy();
    // The scrolling half is the same button for a finger; VoiceOver reads the whole row once, on the pinned half.
    expect(screen.getByText("100 kg", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText("15 Oct 2026", { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entry 2, Lift: Squat, Weight: 100 kg, Day: 15 Oct 2026" })).toBeTruthy();
    // The pinned half: the ID and the identifying field, newest insert first.
    const pinned = within(screen.getByTestId("table-sets-grid-pinned"));
    expect(pinned.getAllByText(/^#\d$/).map((t) => t.props.children)).toEqual(["#2", "#1"]);
    expect(pinned.getByText("Squat")).toBeTruthy();
    // No source column, no "N entries" line: the tab carries the count.
    expect(screen.queryByText("voice")).toBeNull();
    expect(screen.queryByText(/entries$/)).toBeNull();
    await waitFor(() => expect(screen.getByRole("tab", { name: "Sets, 2", selected: true })).toBeOnTheScreen());
  });

  it("opens a row's entry in the record sheet", async () => {
    show();
    await screen.findByText("Squat");
    fireEvent(screen.getByRole("button", { name: /^Entry 2,/ }), "accessibilityAction", {
      nativeEvent: { actionName: "activate" },
    });
    expect(mockPush).toHaveBeenCalledWith(`/record/${R1}?app=gym&table=sets`);
  });

  it("narrows the rows read so far from the search button, and says when nothing matches", async () => {
    show();
    await screen.findByText("Squat");
    fireEvent.press(screen.getByTestId("table-sets-search"));
    fireEvent.changeText(screen.getByTestId("table-sets-search-input"), "ben");
    expect(screen.queryByText("Squat")).toBeNull();
    expect(screen.getByText("Bench")).toBeTruthy();
    fireEvent.changeText(screen.getByTestId("table-sets-search-input"), "deadlift");
    expect(screen.getByText("Nothing matches.")).toBeTruthy();
    // Closing the search clears it.
    fireEvent.press(screen.getByTestId("table-sets-search"));
    expect(screen.getByText("Squat")).toBeTruthy();
  });

  it.each(["light", "dark"] as const)("draws the search field and its keyboard in the %s scheme", async (scheme) => {
    act(() => setAppearance(scheme));
    try {
      show();
      await screen.findByText("Squat");
      fireEvent.press(screen.getByTestId("table-sets-search"));
      const t = THEME[scheme];
      const input = screen.getByTestId("table-sets-search-input");
      expect(input).toHaveStyle({ color: t.ink.ink });
      expect(input.props.placeholderTextColor).toBe(t.placeholder);
      expect(input.props.keyboardAppearance).toBe(scheme);
    } finally {
      act(() => setAppearance("system"));
    }
  });

  it("draws no row for an entry still being saved (no loading row in any list)", async () => {
    routes.push((p) =>
      p === `/api/collections/${C1}/summary`
        ? json(200, { total: 2, pending: [{ captureId: "cap-srv", transcript: "bench 85" }] })
        : undefined,
    );
    show();
    await screen.findByText("Squat");
    expect(screen.queryByText(/Saving…/)).toBeNull();
    expect(screen.queryByText(/bench 85/)).toBeNull();
  });

  it("adds an entry: empty is refused inline, a wrong number says how to fix it, a good one is posted", async () => {
    routes.push((p) => (p === "/api/records" ? json(200, { ok: true, id: "new" }) : undefined));
    show();
    await screen.findByText("Squat");
    expect(screen.getByRole("button", { name: "Add row" })).toBeTruthy();
    fireEvent.press(screen.getByTestId("table-sets-add"));
    const form = "table-sets-form";
    fireEvent.press(screen.getByTestId(`${form}-submit`));
    expect(await screen.findByText("Fill in at least one field.")).toBeTruthy();

    fireEvent.changeText(screen.getByTestId(`${form}-kg`), "heavy");
    fireEvent.press(screen.getByTestId(`${form}-submit`));
    expect(await screen.findByTestId(`${form}-kg-error`)).toHaveTextContent("Enter a number.");
    expect(posts("/api/records")).toHaveLength(0);

    fireEvent.changeText(screen.getByTestId(`${form}-kg`), "102.5");
    fireEvent.changeText(screen.getByTestId(`${form}-lift`), "  ");
    fireEvent.press(screen.getByTestId(`${form}-submit`));
    await waitFor(() => expect(posts("/api/records")).toHaveLength(1));
    // Blanks dropped, the number coerced, the date that defaults to now filled with the server's day.
    expect(posts("/api/records")[0].body).toEqual({ collectionId: C1, data: { kg: 102.5, day: "2026-10-16" } });
    // Saved: the form closes and the table refetches.
    await waitFor(() => expect(screen.queryByTestId(form)).toBeNull());
  });

  it("puts the server's validation answer under its field", async () => {
    routes.push((p) =>
      p === "/api/records" ? json(400, { ok: false, errors: ['/day must match format "date"'] }) : undefined,
    );
    show();
    await screen.findByText("Squat");
    fireEvent.press(screen.getByTestId("table-sets-add"));
    fireEvent.changeText(screen.getByTestId("table-sets-form-day"), "2026-10-01");
    fireEvent.press(screen.getByTestId("table-sets-form-submit"));
    expect(await screen.findByTestId("table-sets-form-day-error")).toHaveTextContent("Enter a date as YYYY-MM-DD.");
  });

  it("fills today with one tap on a date field", async () => {
    routes.push((p) => (p === "/api/records" ? json(200, { ok: true, id: "new" }) : undefined));
    const fields = makeBundle().collections[0].fields.map((f) => (f.key === "day" ? { ...f, options: {} } : f));
    const bundle = makeBundle();
    bundle.collections[0] = { ...bundle.collections[0], fields };
    show(bundle);
    await screen.findByText("Squat");
    fireEvent.press(screen.getByTestId("table-sets-add"));
    fireEvent.press(screen.getByTestId("table-sets-form-day-quick"));
    fireEvent.press(screen.getByTestId("table-sets-form-submit"));
    await waitFor(() => expect(posts("/api/records")).toHaveLength(1));
    expect(posts("/api/records")[0].body).toEqual({ collectionId: C1, data: { day: "2026-10-16" } });
  });

  it("says when a table did not load, with a retry", async () => {
    routes.push((p) => (p === `/api/collections/${C1}/rows` ? json(500, { error: "boom" }) : undefined));
    show();
    expect(await screen.findByText("Sets did not load")).toBeTruthy();
  });

  it("shows one table at a time as underline tabs with their counts, the first at first, and keeps the one picked", async () => {
    const bundle = twoTables();
    const view = show(bundle);
    await screen.findByText("Squat");
    await waitFor(() => expect(screen.getByRole("tab", { name: "Sets, 2", selected: true })).toBeOnTheScreen());
    expect(screen.getByRole("tab", { name: "Runs, 1", selected: false })).toBeOnTheScreen();
    expect(screen.queryByTestId("table-runs")).toBeNull();
    fireEvent.press(screen.getByTestId("tab-runs"));
    expect(await screen.findByText("5 km")).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Runs, 1", selected: true })).toBeOnTheScreen();
    expect(screen.queryByTestId("table-sets")).toBeNull();
    // Back on Data later, the app shows the table picked last.
    view.unmount();
    show(bundle);
    expect(await screen.findByText("5 km")).toBeOnTheScreen();
  });

  it("opens on the table a link names over the one picked last, and keeps it as the pick", async () => {
    const bundle = twoTables();
    const view = show(bundle);
    await screen.findByText("Squat");
    fireEvent.press(screen.getByTestId("tab-runs"));
    expect(await screen.findByText("5 km")).toBeOnTheScreen();
    view.unmount();
    // Home's band links to Sets: Data opens there although Runs was picked.
    const linked = show(bundle, "sets");
    expect(await screen.findByText("Squat")).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: /^Sets/, selected: true })).toBeOnTheScreen();
    linked.unmount();
    show(bundle);
    expect(await screen.findByText("Squat")).toBeOnTheScreen();
  });

  it("ignores a linked table the app does not have", async () => {
    const bundle = twoTables();
    const view = show(bundle);
    await screen.findByText("Squat");
    fireEvent.press(screen.getByTestId("tab-runs"));
    expect(await screen.findByText("5 km")).toBeOnTheScreen();
    view.unmount();
    show(bundle, "gone");
    expect(await screen.findByText("5 km")).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: /^Runs/, selected: true })).toBeOnTheScreen();
  });

  it("says when an app has no tables", () => {
    const bundle = makeBundle();
    bundle.collections = [];
    show(bundle);
    expect(screen.getByText("This app has no tables yet.")).toBeTruthy();
  });
});

describe("helpers", () => {
  it("uses the app's own form for a collection, else a plain one", () => {
    const own = { collection: "sets", fields: ["kg", "lift", "gone"], submitLabel: "Log set" };
    const forms = addFormsFor(
      makeBundle([
        { id: "k1", type: "form", version: 1, title: "Log a set", config: own, position: 0 },
      ] as AppBundle["components"]),
    );
    expect(forms.get("sets")).toEqual({ title: "Log a set", config: own });
    expect(addFormsFor(makeBundle()).get("sets")).toEqual({ title: "Add entry", config: { collection: "sets" } });
    expect(formFields(own, makeBundle().collections[0]).map((f) => f.key)).toEqual(["kg", "lift"]);
  });

  it("counts the rows shown against the total", () => {
    expect(countLine(50, 120, 0)).toBe("Showing 50 of 120 entries");
    expect(countLine(1, 1, 0)).toBe("1 entry");
    expect(countLine(2, 2, 2)).toBe("2 selected");
  });

  it("tells which pending captures have landed", () => {
    expect(landed(["a", "b"], ["b", "c"])).toEqual(["a"]);
  });
});
