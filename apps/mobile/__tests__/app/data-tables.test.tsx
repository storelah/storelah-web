import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  waitForElementToBeRemoved,
  within,
} from "@testing-library/react-native";

import { addFormsFor, DataTables, forgetPickedTables, landed } from "@/features/app/DataTables";
import type { AppBundle } from "@/lib/api/queries/apps";
import { countLine } from "@/renderer/DataTable";
import { formFields } from "@/renderer/views/form";
import { usePendingStore } from "@/store/pending";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

notifyManager.setNotifyFunction((fn) => act(fn));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const ISO = "2026-10-01T00:00:00Z";
const C1 = "11111111-1111-4111-8111-111111111111";
const R1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const R2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const BATCH = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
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
  forgetPickedTables();
  routes = [];
  sent.length = 0;
  usePendingStore.getState().clear();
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
      <DataTables bundle={bundle} table={table} />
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

describe("My data", () => {
  it("draws every field as a column, newest first, with the summary's total", async () => {
    show();
    await screen.findByText("Squat");
    expect(screen.getByText("Lift")).toBeTruthy();
    expect(screen.getByText("Weight")).toBeTruthy();
    expect(screen.getByText("100 kg")).toBeTruthy();
    expect(screen.getByText("#2")).toBeTruthy();
    expect(screen.getByText("voice")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("table-sets-count")).toHaveTextContent("2 entries"));
  });

  it("lists entries still being saved first: the server's and this phone's own", async () => {
    usePendingStore.getState().add({ captureId: "cap-mine", collectionId: C1, heard: "deadlift 140" });
    routes.push((p) =>
      p === `/api/collections/${C1}/summary`
        ? json(200, { total: 2, pending: [{ captureId: "cap-srv", transcript: "bench 85" }] })
        : undefined,
    );
    show();
    await screen.findByTestId("pending-cap-srv");
    expect(screen.getByText("Saving… “bench 85”")).toBeTruthy();
    expect(screen.getByText("Saving… “deadlift 140”")).toBeTruthy();
  });

  it("deletes the selected rows at once and Undo restores the batch", async () => {
    // The server's side: deleted rows leave the table until their batch is restored.
    let gone: string[] = [];
    routes.push((p, init) => {
      if (p === `/api/collections/${C1}/records/delete`) {
        gone = JSON.parse(String(init.body)).ids;
        return json(200, { batchId: BATCH, count: gone.length });
      }
      if (p === "/api/records/restore") {
        gone = [];
        return json(200, { restored: 1 });
      }
      if (p === `/api/collections/${C1}/rows`)
        return json(200, { ...ROWS, rows: ROWS.rows.filter((r) => !gone.includes(r.id)) });
      if (p === `/api/collections/${C1}/summary`) return json(200, { total: 2 - gone.length, pending: [] });
      return undefined;
    });
    show();
    await screen.findByText("Squat");
    fireEvent.press(screen.getByTestId(`row-${R1}`));
    expect(screen.getByTestId(`row-${R1}`).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId("table-sets-count")).toHaveTextContent("1 selected");
    fireEvent.press(screen.getByTestId("table-sets-delete"));
    // Gone from the table before the server answers; Undo is offered until dismissed. The rows are hidden only after
    // the delete's onMutate awaits cancelQueries, so the first check sees them; waitForElementToBeRemoved retries
    // cheaply, where a failed `expect(element).toBeNull()` pretty-prints the whole rendered tree on every poll
    // (hundreds of ms, seconds under a loaded run, which is what pushed this test past jest's 5 s).
    await waitForElementToBeRemoved(() => screen.queryByText("Squat"));
    const banner = await screen.findByTestId("table-sets-undo");
    expect(within(banner).getByText("1 entry deleted")).toBeTruthy();
    await waitFor(() => expect(posts(`/api/collections/${C1}/records/delete`)).toHaveLength(1));
    expect(posts(`/api/collections/${C1}/records/delete`)[0].body).toEqual({ ids: [R1] });

    fireEvent.press(within(banner).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(posts("/api/records/restore")).toHaveLength(1));
    expect(posts("/api/records/restore")[0].body).toEqual({ batchId: BATCH });
    expect(screen.queryByTestId("table-sets-undo")).toBeNull();
    await screen.findByText("Squat");
    await waitFor(() => expect(screen.getByTestId("table-sets-count")).toHaveTextContent("2 entries"));
  });

  it("brings the rows back and offers no Undo when the delete is refused", async () => {
    routes.push((p) =>
      p === `/api/collections/${C1}/records/delete`
        ? json(400, { error: "ids must be a list of entry ids" })
        : undefined,
    );
    show();
    await screen.findByText("Squat");
    fireEvent.press(screen.getByTestId(`row-${R1}`));
    fireEvent.press(screen.getByTestId("table-sets-delete"));
    await screen.findByText("ids must be a list of entry ids");
    expect(screen.queryByTestId("table-sets-undo")).toBeNull();
    await screen.findByText("Squat");
  });

  it("adds an entry: empty is refused inline, a wrong number says how to fix it, a good one is posted", async () => {
    routes.push((p) => (p === "/api/records" ? json(200, { ok: true, id: "new" }) : undefined));
    show();
    await screen.findByText("Squat");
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

  it("shows one table at a time when the app has more, the first at first, and keeps the one picked", async () => {
    const bundle = twoTables();
    const view = show(bundle);
    await screen.findByText("Squat");
    expect(screen.getByRole("tab", { name: "Sets", selected: true })).toBeOnTheScreen();
    expect(screen.queryByTestId("table-runs")).toBeNull();
    fireEvent.press(screen.getByTestId("data-table-pick-runs"));
    expect(await screen.findByText("5 km")).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Runs", selected: true })).toBeOnTheScreen();
    expect(screen.queryByTestId("table-sets")).toBeNull();
    // "Add Entry" adds to the table shown.
    expect(within(screen.getByTestId("table-runs")).getByText("Runs")).toBeOnTheScreen();
    // Back on My data later, the app shows the table picked last.
    view.unmount();
    show(bundle);
    expect(await screen.findByText("5 km")).toBeOnTheScreen();
  });

  it("keeps a table's Undo across switching to another table and back", async () => {
    let gone: string[] = [];
    const bundle = twoTables();
    routes.unshift((p, init) => {
      if (p === `/api/collections/${C1}/records/delete`) {
        gone = JSON.parse(String(init.body)).ids;
        return json(200, { batchId: BATCH, count: gone.length });
      }
      if (p === "/api/records/restore") {
        gone = [];
        return json(200, { restored: 1 });
      }
      if (p === `/api/collections/${C1}/rows`)
        return json(200, { ...ROWS, rows: ROWS.rows.filter((r) => !gone.includes(r.id)) });
      return undefined;
    });
    show(bundle);
    await screen.findByText("Squat");
    fireEvent.press(screen.getByTestId(`row-${R1}`));
    fireEvent.press(screen.getByTestId("table-sets-delete"));
    await screen.findByTestId("table-sets-undo");
    await waitFor(() => expect(posts(`/api/collections/${C1}/records/delete`)).toHaveLength(1));

    fireEvent.press(screen.getByTestId("data-table-pick-runs"));
    expect(await screen.findByText("5 km")).toBeOnTheScreen();
    // Sets is hidden, from sight and from VoiceOver, while Runs is shown.
    expect(screen.queryByTestId("table-sets")).toBeNull();
    expect(screen.queryByTestId("table-sets-undo")).toBeNull();

    fireEvent.press(screen.getByTestId("data-table-pick-sets"));
    const banner = await screen.findByTestId("table-sets-undo");
    expect(within(banner).getByText("1 entry deleted")).toBeTruthy();
    fireEvent.press(within(banner).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(posts("/api/records/restore")).toHaveLength(1));
    expect(posts("/api/records/restore")[0].body).toEqual({ batchId: BATCH });
    await screen.findByText("Squat");
  });

  it("opens on the table a link names over the one picked last, and keeps it as the pick", async () => {
    const bundle = twoTables();
    const view = show(bundle);
    await screen.findByText("Squat");
    fireEvent.press(screen.getByTestId("data-table-pick-runs"));
    expect(await screen.findByText("5 km")).toBeOnTheScreen();
    view.unmount();
    // Home's Today card links to Sets: My data opens there although Runs was picked.
    const linked = show(bundle, "sets");
    expect(await screen.findByText("Squat")).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Sets", selected: true })).toBeOnTheScreen();
    linked.unmount();
    show(bundle);
    expect(await screen.findByText("Squat")).toBeOnTheScreen();
  });

  it("ignores a linked table the app does not have", async () => {
    const bundle = twoTables();
    const view = show(bundle);
    await screen.findByText("Squat");
    fireEvent.press(screen.getByTestId("data-table-pick-runs"));
    expect(await screen.findByText("5 km")).toBeOnTheScreen();
    view.unmount();
    show(bundle, "gone");
    expect(await screen.findByText("5 km")).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Runs", selected: true })).toBeOnTheScreen();
  });

  it("has no table picker for an app with one table", async () => {
    show();
    await screen.findByText("Squat");
    expect(screen.queryByTestId("data-tables-picker")).toBeNull();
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
