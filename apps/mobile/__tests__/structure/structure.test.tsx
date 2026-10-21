// The Settings view (T35; web SchemaEditor, PublishTemplateSection, DeleteAppSection, AppIdentityEditor), round-tripped
// against a mocked API: columns are listed with their type and options, added (POST .../fields with only what the type
// uses), their context edited in place (PATCH .../fields/:id {description}) and removed after an alert that names the
// components going with them (DELETE .../fields/:id); the publish sheet makes a draft (POST /api/templates), shows it
// and publishes or discards it; Delete App needs the typed name and an alert, sends it, and leaves for the Apps tab;
// the rename sheet PATCHes {name}.
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert, type AlertButton } from "react-native";

import { columnRequest } from "@/features/structure/AddColumn";
import { columnSummary, removalMessage } from "@/features/structure/CollectionSchema";
import { IdentityEditor, identityHref } from "@/features/structure/IdentityEditor";
import { PublishSheet, publishHref } from "@/features/structure/PublishTemplate";
import { StructureView } from "@/features/structure/StructureView";
import type { AppBundle } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";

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
    expect(publishHref("my app")).toBe("/apps/my%20app/publish");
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
    expect(screen.getByTestId("publish-template")).toBeOnTheScreen();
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

  it("opens the rename sheet and the publish sheet", () => {
    mount(<StructureView bundle={makeBundle()} canEdit />);
    // The name row shows the name, no app icon.
    expect(screen.getByRole("button", { name: "Name, Gym Log" })).toBeOnTheScreen();
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    activate("structure-identity");
    expect(mockPush).toHaveBeenLastCalledWith("/apps/gym/identity");
    activate("publish-template-open");
    expect(mockPush).toHaveBeenLastCalledWith("/apps/gym/publish");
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

const TEMPLATE = {
  slug: "gym-log-ab12",
  name: "Lifting log",
  description: "Sets and reps",
  goodFor: "",
  category: "health",
  starter: false,
  color: null,
  icon: "dumbbell",
  iconColor: null,
  authorName: "Lim",
  isDefault: false,
  isMine: true,
  status: "draft",
  adoptCount: 0,
  collections: 2,
  components: 1,
  componentTypes: ["chart"],
};

describe("publish sheet", () => {
  it("makes a draft, shows it with its export notes, and publishes it", async () => {
    reply = (s) => {
      if (s.method === "POST" && s.path === "/api/templates")
        return json(201, {
          template: TEMPLATE,
          warnings: ["No date column"],
          skipped: ['summary_card "Broken card": missing aggregate'],
        });
      if (s.method === "POST" && s.path === "/api/templates/gym-log-ab12/publish")
        return json(200, { template: { ...TEMPLATE, status: "published" } });
      return s.path === "/api/apps/gym" ? json(200, makeBundle()) : json(200, { templates: [], mine: [] });
    };
    const onClose = jest.fn();
    mount(<PublishSheet slug="gym" onClose={onClose} />);
    // The app's name and description to start with; a category is required.
    expect(screen.getByTestId("publish-name").props.value).toBe("Gym Log");
    expect(screen.getByTestId("publish-description").props.value).toBe("Sets and reps");
    expect(screen.getByTestId("publish-preview")).toBeDisabled();
    fireEvent.changeText(screen.getByTestId("publish-name"), " Lifting log ");
    activate("publish-category-health");
    fireEvent.changeText(screen.getByTestId("publish-good-for"), " New lifters ");
    activate("publish-preview");

    expect(await screen.findByTestId("publish-draft")).toBeOnTheScreen();
    expect(writes()[0]).toEqual({
      path: "/api/templates",
      method: "POST",
      body: {
        appSlug: "gym",
        name: "Lifting log",
        description: "Sets and reps",
        goodFor: "New lifters",
        category: "health",
      },
    });
    expect(screen.getByText("Health & fitness · 2 tables · 1 view")).toBeOnTheScreen();
    expect(screen.getByText("2 notes on how it was exported")).toBeOnTheScreen();
    expect(screen.getByText('• Left out: summary_card "Broken card": missing aggregate')).toBeOnTheScreen();

    activate("publish-confirm");
    expect(await screen.findByTestId("publish-done")).toBeOnTheScreen();
    expect(writes()[1]).toMatchObject({ path: "/api/templates/gym-log-ab12/publish", method: "POST" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("lists every reason a draft could not be made", async () => {
    reply = () => json(400, { error: "This app would not make a working template.", errors: ["No tables"] });
    mount(<PublishSheet slug="gym" onClose={jest.fn()} />);
    activate("publish-category-other");
    activate("publish-preview");
    expect(await screen.findByTestId("publish-error")).toHaveTextContent(
      "This app would not make a working template.\nNo tables",
    );
  });

  it("discards the draft after an alert and closes", async () => {
    reply = (s) =>
      s.method === "POST"
        ? json(201, { template: TEMPLATE, warnings: [], skipped: [] })
        : s.path === "/api/apps/gym"
          ? json(200, makeBundle())
          : json(200, { ok: true });
    answerAlert("Discard");
    const onClose = jest.fn();
    mount(<PublishSheet slug="gym" onClose={onClose} />);
    activate("publish-category-money");
    activate("publish-preview");
    await screen.findByTestId("publish-draft");
    expect(screen.queryByTestId("publish-notes")).toBeNull();
    activate("publish-discard");
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(writes()[1]).toEqual({ path: "/api/templates/gym-log-ab12", method: "DELETE", body: undefined });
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
});
