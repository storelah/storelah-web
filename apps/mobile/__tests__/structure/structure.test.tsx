// The Settings view (T35; web SchemaEditor, DeleteAppSection, AppIdentityEditor), round-tripped
// against a mocked API: columns are listed with their type and options, added (POST .../fields with only what the type
// uses), their context edited in place (PATCH .../fields/:id {description}) and removed after an alert that names the
// components going with them (DELETE .../fields/:id); there is no way to publish the app as a template; Delete App needs the typed name and an alert, sends it, and leaves for the Apps tab;
// the rename sheet PATCHes {name}.
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert, Keyboard, type AlertButton } from "react-native";

import { columnRequest } from "@/features/structure/AddColumn";
import { columnSummary, removalMessage } from "@/features/structure/CollectionSchema";
import { DeleteApp } from "@/features/structure/DeleteApp";
import { IdentityEditor, identityHref } from "@/features/structure/IdentityEditor";
import { StructureView } from "@/features/structure/StructureView";
import type { AppBundle } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { TreeScrollContext } from "@/renderer/tree/scroll";
import { setAppearance } from "@/ui/appearance";
import { THEME, ThemeInkProvider } from "@/ui/tokens";

const mockPush = jest.fn();
const mockNavigate = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush, navigate: mockNavigate }) }));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

notifyManager.setNotifyFunction((fn) => act(fn));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const ISO = "2026-10-01T00:00:00Z";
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

function makeBundle(over: Partial<AppBundle> = {}): AppBundle {
  return {
    app: {
      id: "app-1",
      slug: "gym",
      name: "Gym Log",
      description: "Sets and reps",
      color: null,
      themed: false,
      icon: "dumbbell",
      iconColor: null,
      createdAt: ISO,
    },
    collections: [
      {
        id: "col-1",
        appId: "app-1",
        key: "sets",
        label: "Sets",
        description: "Every set you lift",
        dateFieldKey: "day",
        position: 0,
        recordCount: 2,
        createdAt: ISO,
        fields: [
          field("day", "Day", "date", {}, 0),
          field("weight", "Weight", "number", { unit: "kg" }, 1),
          field("cost", "Cost", "currency", {}, 2),
          field(
            "lift",
            "Lift",
            "select",
            {
              choices: [
                { value: "bench", label: "Bench" },
                { value: "squat", label: "Squat" },
              ],
            },
            3,
          ),
        ] as AppBundle["collections"][number]["fields"],
      },
      {
        id: "col-2",
        appId: "app-1",
        key: "notes",
        label: "Notes",
        description: "",
        dateFieldKey: null,
        position: 1,
        createdAt: ISO,
        fields: [field("text", "Text", "text", null, 0)] as AppBundle["collections"][number]["fields"],
      },
    ],
    components: [
      {
        id: "k1",
        type: "chart",
        version: 1,
        title: "Weight by day",
        config: { collection: "sets", kind: "line", x: { field: "day" }, y: { field: "weight", aggregate: "sum" } },
        position: 0,
        valid: true,
        errors: [],
      },
      {
        id: "k2",
        type: "summary_card",
        version: 2,
        title: "Broken card",
        config: { collection: "sets" },
        position: 1,
        valid: false,
        errors: ["missing aggregate"],
      },
    ],
    theme: { name: null, chart: [], tokens: {} },
    views: ["overview", "data", "recordings", "structure"],
    today: "2026-10-16",
    ...over,
  };
}

type Sent = { path: string; method: string; body: unknown };
let sent: Sent[] = [];
let reply: (s: Sent) => Response | Promise<Response>;

beforeEach(() => {
  sent = [];
  mockPush.mockReset();
  mockNavigate.mockReset();
  reply = () => json(500, { error: "unexpected" });
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const s = {
      path: url.replace(/^https?:\/\/[^/]+/, ""),
      method: init.method ?? "GET",
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    };
    sent.push(s);
    return reply(s);
  });
});

afterEach(() => jest.restoreAllMocks());

let client: QueryClient;
function mount(ui: React.ReactElement, bundle: AppBundle | null = makeBundle()) {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } },
  });
  if (bundle) client.setQueryData(qk.app(bundle.app.slug), bundle);
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const activate = (testID: string) =>
  fireEvent(screen.getByTestId(testID), "accessibilityAction", { nativeEvent: { actionName: "activate" } });
const writes = () => sent.filter((s) => s.method !== "GET");

/** Answers the next alert with the button labelled `choice`, and keeps what it said. */
function answerAlert(choice: string) {
  const shown: { title: string; message?: string }[] = [];
  jest.spyOn(Alert, "alert").mockImplementation((title, message, buttons?: AlertButton[]) => {
    shown.push({ title, message });
    buttons?.find((b) => b.text === choice)?.onPress?.();
  });
  return shown;
}

describe("helpers", () => {
  it("sends only what a column's type uses", () => {
    const base = {
      label: " Where ",
      type: "text" as const,
      choices: "a",
      unit: "kg",
      currency: "usd",
      description: "",
    };
    expect(columnRequest(base)).toEqual({ label: "Where", type: "text" });
    expect(columnRequest({ ...base, type: "select", choices: " Home, ,Office " })).toEqual({
      label: "Where",
      type: "select",
      choices: ["Home", "Office"],
    });
    expect(columnRequest({ ...base, type: "number", description: " The place " })).toEqual({
      label: "Where",
      type: "number",
      unit: "kg",
      description: "The place",
    });
    expect(columnRequest({ ...base, type: "currency" })).toEqual({ label: "Where", type: "currency", currency: "USD" });
    expect(columnRequest({ ...base, type: "currency", currency: " " })).toMatchObject({ currency: "MYR" });
  });

  it("summarises a column and names what a removal takes with it", () => {
    const b = makeBundle();
    const [day, weight, cost, lift] = b.collections[0].fields;
    expect(columnSummary(day)).toBe("Date");
    expect(columnSummary(weight)).toBe("Number · kg");
    expect(columnSummary(cost)).toBe("Money · MYR");
    expect(columnSummary(lift)).toBe("Choice · Bench, Squat");
    expect(removalMessage(b.collections[0], weight, b.components)).toMatch(/removed with it: Weight by day\.$/);
    // An invalid component is not planned for (as on the web), and a column nothing needs takes nothing.
    expect(removalMessage(b.collections[0], lift, b.components)).not.toMatch(/removed with it/);
  });

  it("links the sheets by slug", () => {
    expect(identityHref("my app")).toBe("/apps/my%20app/identity");
  });
});

describe("Settings view", () => {
  it("lists tables, columns and components, with the controls only for a writable session", () => {
    const { rerender } = mount(<StructureView bundle={makeBundle()} canEdit />);
    expect(screen.getByText("Every set you lift")).toBeOnTheScreen();
    expect(screen.getByText("Number · kg")).toBeOnTheScreen();
    expect(screen.getByText("Choice · Bench, Squat")).toBeOnTheScreen();
    expect(screen.getByText("chart · v1")).toBeOnTheScreen();
    expect(screen.getByText("Valid")).toBeOnTheScreen();
    expect(screen.getByText("Invalid")).toBeOnTheScreen();
    expect(screen.getByTestId("component-k2-errors")).toHaveTextContent("missing aggregate");
    expect(screen.getByTestId("structure-identity")).toBeOnTheScreen();
    // People no longer publish their apps as templates.
    expect(screen.queryByTestId("publish-template")).toBeNull();
    expect(screen.queryByText(/publish/i)).toBeNull();
    expect(screen.getByTestId("delete-app")).toBeOnTheScreen();
    // A table's only column cannot be removed.
    expect(screen.getByTestId("column-text-remove")).toBeDisabled();

    rerender(
      <QueryClientProvider client={client}>
        <StructureView bundle={makeBundle()} canEdit={false} />
      </QueryClientProvider>,
    );
    expect(screen.getByText("Number · kg")).toBeOnTheScreen();
    expect(screen.queryByTestId("structure-sets-add")).toBeNull();
    expect(screen.queryByTestId("column-weight-remove")).toBeNull();
    expect(screen.queryByTestId("structure-identity")).toBeNull();
    expect(screen.queryByTestId("publish-template")).toBeNull();
    expect(screen.queryByTestId("delete-app")).toBeNull();
  });

  it("opens the rename sheet", () => {
    mount(<StructureView bundle={makeBundle()} canEdit />);
    // The name row shows the name, no app icon.
    expect(screen.getByRole("button", { name: "Name, Gym Log" })).toBeOnTheScreen();
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    activate("structure-identity");
    expect(mockPush).toHaveBeenLastCalledWith("/apps/gym/identity");
  });

  it("adds a column with what its type needs, then refetches the app", async () => {
    reply = (s) =>
      s.method === "POST"
        ? json(200, { ok: true, field: field("place", "Place", "select", {}, 4) })
        : json(200, makeBundle());
    mount(<StructureView bundle={makeBundle()} canEdit />);
    const invalidate = jest.spyOn(client, "invalidateQueries");
    activate("structure-sets-add");
    fireEvent.changeText(screen.getByTestId("add-column-name"), "Place");
    activate("add-column-type-select");
    // A choice column needs its choices before it can be added.
    expect(screen.getByTestId("add-column-submit")).toBeDisabled();
    fireEvent.changeText(screen.getByTestId("add-column-choices"), "Home, Gym");
    activate("add-column-submit");
    await act(async () => {});
    await waitFor(() => expect(screen.queryByTestId("add-column")).toBeNull());
    expect(writes()).toEqual([
      {
        path: "/api/collections/col-1/fields",
        method: "POST",
        body: { label: "Place", type: "select", choices: ["Home", "Gym"] },
      },
    ]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: qk.app("gym") });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: qk.collection("col-1") });
  });

  it("edits a column's context in place and sends only {description}; empty asks the server to write one", async () => {
    const saved = field("weight", "Weight", "number", { unit: "kg" }, 1);
    reply = (s) =>
      s.method === "PATCH"
        ? json(200, { ok: true, field: { ...saved, description: "Weight lifted in kg" } })
        : json(200, makeBundle());
    mount(<StructureView bundle={makeBundle()} canEdit />);
    const invalidate = jest.spyOn(client, "invalidateQueries");
    // A column without one says so, and offers to add it.
    expect(screen.getByTestId("column-weight-context")).toHaveTextContent("Add what goes in it");
    activate("column-weight-context");
    fireEvent.changeText(screen.getByTestId("column-weight-context-input"), " Weight lifted in kg ");
    activate("column-weight-context-save");
    await act(async () => {});
    await waitFor(() => expect(screen.queryByTestId("column-weight-context-editor")).toBeNull());
    activate("column-cost-context");
    activate("column-cost-context-save");
    await act(async () => {});
    await waitFor(() => expect(screen.queryByTestId("column-cost-context-editor")).toBeNull());
    expect(writes()).toEqual([
      { path: "/api/collections/col-1/fields/f-weight", method: "PATCH", body: { description: "Weight lifted in kg" } },
      { path: "/api/collections/col-1/fields/f-cost", method: "PATCH", body: { description: "" } },
    ]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: qk.app("gym") });
  });

  it("shows a column's context without the edit control for a read-only session", () => {
    const b = makeBundle();
    b.collections[0].fields[1] = { ...b.collections[0].fields[1], description: "Weight lifted in kg" };
    mount(<StructureView bundle={b} canEdit={false} />, b);
    expect(screen.getByText("Weight lifted in kg")).toBeOnTheScreen();
    expect(screen.queryByTestId("column-weight-context")).toBeNull();
  });

  it("says why a column was not added, in the server's words", async () => {
    reply = () => json(400, { ok: false, error: "A table can have at most 10 columns." });
    mount(<StructureView bundle={makeBundle()} canEdit />);
    activate("structure-sets-add");
    fireEvent.changeText(screen.getByTestId("add-column-name"), "More");
    activate("add-column-submit");
    expect(await screen.findByTestId("add-column-error")).toHaveTextContent("A table can have at most 10 columns.");
    expect(screen.getByTestId("add-column")).toBeOnTheScreen();
  });

  it("removes a column after an alert naming the components that go with it", async () => {
    reply = (s) =>
      s.method === "DELETE"
        ? json(200, { ok: true, key: "weight", removedComponents: ["k1"], clearedRecords: 2 })
        : json(200, makeBundle());
    const shown = answerAlert("Remove Column");
    mount(<StructureView bundle={makeBundle()} canEdit />);
    activate("column-weight-remove");
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(shown[0].title).toBe("Remove “Weight”?");
    expect(shown[0].message).toContain("These need the column and are removed with it: Weight by day.");
    expect(writes()[0]).toEqual({ path: "/api/collections/col-1/fields/f-weight", method: "DELETE", body: undefined });
  });

  it("removes nothing when the alert is cancelled", async () => {
    answerAlert("Cancel");
    mount(<StructureView bundle={makeBundle()} canEdit />);
    activate("column-weight-remove");
    await act(async () => {});
    expect(writes()).toHaveLength(0);
  });
});

describe("Delete App", () => {
  it("needs the typed name and the alert, sends the name, and leaves for the Apps tab", async () => {
    reply = (s) => (s.method === "DELETE" ? json(200, { ok: true }) : json(200, { apps: [] }));
    const shown = answerAlert("Delete App");
    mount(<StructureView bundle={makeBundle()} canEdit />);
    client.setQueryData(qk.apps, { apps: [{ ...makeBundle().app, collections: [] }] });
    expect(screen.getByTestId("delete-app-confirm")).toBeDisabled();
    fireEvent.changeText(screen.getByTestId("delete-app-name"), "gym log");
    expect(screen.getByTestId("delete-app-confirm")).toBeDisabled();
    fireEvent.changeText(screen.getByTestId("delete-app-name"), " Gym Log ");
    activate("delete-app-confirm");
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/apps"));
    expect(shown[0].title).toBe("Delete “Gym Log”?");
    expect(writes()).toEqual([{ path: "/api/apps/gym", method: "DELETE", body: { name: "Gym Log" } }]);
    expect(client.getQueryData<{ apps: unknown[] }>(qk.apps)?.apps).toEqual([]);
  });

  it("stays and says why when the server refuses", async () => {
    reply = () => json(400, { error: "Type the app's name exactly to delete it." });
    answerAlert("Delete App");
    mount(<StructureView bundle={makeBundle()} canEdit />);
    fireEvent.changeText(screen.getByTestId("delete-app-name"), "Gym Log");
    activate("delete-app-confirm");
    expect(await screen.findByTestId("delete-app-error")).toHaveTextContent(
      "Type the app's name exactly to delete it.",
    );
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

describe("Delete App with the keyboard up", () => {
  const app = { slug: "gym", name: "Gym" };
  type Listener = () => void;

  function showIt(keyboardUp = false) {
    const toEnd = jest.fn();
    let shown: Listener = () => {};
    const remove = jest.fn();
    jest.spyOn(Keyboard, "isVisible").mockReturnValue(keyboardUp);
    jest.spyOn(Keyboard, "addListener").mockImplementation(((_: string, cb: Listener) => {
      shown = cb;
      return { remove };
    }) as never);
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        <TreeScrollContext.Provider value={{ toCard: jest.fn(), showFoot: jest.fn(), toEnd, showBelow: jest.fn() }}>
          <DeleteApp app={app} />
        </TreeScrollContext.Provider>
      </QueryClientProvider>,
    );
    return { toEnd, shown: () => shown(), remove, view };
  }

  afterEach(() => jest.restoreAllMocks());

  it("brings the page's end into view once the keyboard is up, so the button under the field isn't behind it", () => {
    const { toEnd, shown } = showIt();
    fireEvent(screen.getByTestId("delete-app-name"), "focus");
    expect(toEnd).not.toHaveBeenCalled();
    act(() => shown());
    expect(toEnd).toHaveBeenCalledTimes(1);
  });

  it("does it at once when the keyboard is already up", () => {
    const { toEnd } = showIt(true);
    fireEvent(screen.getByTestId("delete-app-name"), "focus");
    expect(toEnd).toHaveBeenCalledTimes(1);
  });

  it("only listens while the field is focused", () => {
    const { toEnd, shown, remove } = showIt();
    act(() => shown());
    expect(toEnd).not.toHaveBeenCalled();
    expect(Keyboard.addListener).not.toHaveBeenCalled();
    fireEvent(screen.getByTestId("delete-app-name"), "focus");
    expect(Keyboard.addListener).toHaveBeenCalledTimes(1);
    fireEvent(screen.getByTestId("delete-app-name"), "blur");
    expect(remove).toHaveBeenCalled();
  });
});

describe("identity sheet", () => {
  it("edits the name only: no icon is shown or picked, and the save sends {name} so the stored icon stays", async () => {
    // The server keeps what was saved: the refetch after the save brings it back.
    let saved = makeBundle();
    reply = (s) => {
      if (s.method !== "PATCH")
        return json(200, s.path === "/api/apps" ? { apps: [{ ...saved.app, collections: [] }] } : saved);
      saved = { ...saved, app: { ...saved.app, ...(s.body as object) } };
      return json(200, { ok: true });
    };
    const onClose = jest.fn();
    mount(<IdentityEditor slug="gym" onClose={onClose} />);
    client.setQueryData(qk.apps, { apps: [{ ...makeBundle().app, collections: [] }] });
    expect(screen.queryAllByTestId(/^(app|identity)-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    fireEvent.changeText(screen.getByTestId("identity-name"), "  Lifts  ");
    activate("identity-save");
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(writes()).toEqual([{ path: "/api/apps/gym", method: "PATCH", body: { name: "Lifts" } }]);
    expect(client.getQueryData<AppBundle>(qk.app("gym"))?.app).toMatchObject({ name: "Lifts", icon: "dumbbell" });
    expect(client.getQueryData<{ apps: { name: string }[] }>(qk.apps)?.apps[0].name).toBe("Lifts");
  });

  it("cannot save an empty name, and keeps the sheet open with the server's reason", async () => {
    reply = () => json(400, { error: "A name of 1 to 30 characters" });
    const onClose = jest.fn();
    mount(<IdentityEditor slug="gym" onClose={onClose} />);
    fireEvent.changeText(screen.getByTestId("identity-name"), "   ");
    expect(screen.getByTestId("identity-save")).toBeDisabled();
    fireEvent.changeText(screen.getByTestId("identity-name"), "Gym");
    activate("identity-save");
    expect(await screen.findByTestId("identity-error")).toHaveTextContent("A name of 1 to 30 characters");
    expect(onClose).not.toHaveBeenCalled();
    activate("identity-cancel");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  // Dark mode (Settings › Appearance): the sheet, its field and its keyboard on the dark page; Save, in the default
  // near-black accent, turns to the ink where that would vanish on the dark page.
  it.each(["light", "dark"] as const)("draws the sheet, its field and Save in the %s scheme", (scheme) => {
    act(() => setAppearance(scheme));
    try {
      mount(
        <ThemeInkProvider>
          <IdentityEditor slug="gym" onClose={jest.fn()} />
        </ThemeInkProvider>,
      );
      const t = THEME[scheme];
      expect(screen.getByTestId("identity-sheet")).toHaveStyle({ backgroundColor: t.ink.bg });
      const field = screen.getByTestId("identity-name");
      expect(field).toHaveStyle({ color: t.ink.ink, backgroundColor: t.ink.bg, borderColor: t.ink.lineStrong });
      expect(field.props.placeholderTextColor).toBe(t.placeholder);
      expect(field.props.keyboardAppearance).toBe(scheme);
      if (scheme === "dark") expect(screen.getByText("Save")).toHaveStyle({ color: t.ink.ink });
    } finally {
      act(() => setAppearance("system"));
    }
  });
});
