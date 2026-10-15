// The design sheet (T34; web DesignViewBox.tsx + ViewPreview.tsx), round-tripped against a mocked API: a request of at
// least four characters is sent to POST /api/apps/:slug/views/design, the answer is drawn as the Overview's own custom
// card with what it is drawn from and the AI disclosure, and "Add to Overview" posts {title, config} to
// POST /api/apps/:slug/views, refetches the app and closes the sheet. Failures say what to do in the server's words.
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";

import type { CustomConfig } from "@storelah/shared/registry/custom";

import { AddComponentButton, DesignViewBox, DESIGN_STEPS, designHref } from "@/features/design/DesignViewBox";
import { AI_DISCLOSURE, ViewPreview } from "@/features/design/ViewPreview";
import { qk } from "@/lib/api/queries/keys";
import type { DesignedView } from "@/lib/api/queries/views";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

notifyManager.setNotifyFunction((fn) => act(fn));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const CONFIG: CustomConfig = {
  collection: "bills",
  wide: true,
  queries: [{ name: "spent", kind: "value", aggregate: "sum", field: "amount" }],
  blocks: [{ type: "stat", label: "Spent this month", value: { query: "spent" }, format: "currency" }],
};

const VIEW: DesignedView = {
  kind: "blocks",
  title: "Monthly spend",
  config: CONFIG,
  preview: { spent: { kind: "value", value: 420 } },
  example: true,
  collection: {
    key: "bills",
    label: "Bills",
    fields: [
      { key: "amount", label: "Amount", type: "currency", options: { currency: "MYR" } },
    ] as unknown as DesignedView["collection"]["fields"],
  },
};

type Sent = { path: string; method: string; body: unknown };
let sent: Sent[] = [];
let designReply: () => Response | Promise<Response>;

beforeEach(() => {
  sent = [];
  mockPush.mockReset();
  designReply = () => json(200, VIEW);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, "");
    const method = init.method ?? "GET";
    sent.push({ path, method, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    if (method === "POST" && path === "/api/apps/home/views/design") return designReply();
    if (method === "POST" && path === "/api/apps/home/views") return json(200, { id: "comp-9" });
    if (method === "GET" && path === "/api/apps/home") return json(404, { error: "App not found" });
    return json(500, { error: `unexpected ${method} ${path}` });
  });
});

let client: QueryClient;
function mount(ui: React.ReactElement) {
  // gcTime Infinity: no garbage-collection timers left running after a test.
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const activate = (testID: string) =>
  fireEvent(screen.getByTestId(testID), "accessibilityAction", { nativeEvent: { actionName: "activate" } });
const posts = (path: string) => sent.filter((s) => s.method === "POST" && s.path === path);

describe("Add Component", () => {
  it("opens the app's design sheet", () => {
    mount(<AddComponentButton slug="home" />);
    activate("add-component");
    expect(mockPush).toHaveBeenCalledWith(designHref("home"));
    expect(designHref("my app")).toBe("/apps/my%20app/design");
  });
});

describe("design sheet", () => {
  it("designs a view, previews it with the disclosure, and adds it to the Overview", async () => {
    const onClose = jest.fn();
    mount(<DesignViewBox slug="home" onClose={onClose} />);
    const invalidate = jest.spyOn(client, "invalidateQueries");
    // Under four characters nothing is sent.
    fireEvent.changeText(screen.getByTestId("design-input"), "sum");
    activate("design-create");
    expect(posts("/api/apps/home/views/design")).toHaveLength(0);

    // The server answers when the test says so, so the working line can be seen.
    let answer: () => void = () => {};
    designReply = () => new Promise((done) => (answer = () => done(json(200, VIEW))));
    fireEvent.changeText(screen.getByTestId("design-input"), "  how much I spent this month  ");
    activate("design-create");
    expect(await screen.findByTestId("design-working")).toBeOnTheScreen();
    expect(screen.getByText(DESIGN_STEPS[0])).toBeOnTheScreen();
    await act(async () => answer());
    expect(await screen.findByTestId("view-preview-card")).toBeOnTheScreen();
    expect(posts("/api/apps/home/views/design")[0].body).toEqual({ request: "how much I spent this month" });
    expect(screen.getByText("Monthly spend")).toBeOnTheScreen();
    expect(screen.getByText("Spent this month")).toBeOnTheScreen();
    expect(screen.getByText("Example numbers until you add entries.")).toBeOnTheScreen();
    expect(screen.getByText(AI_DISCLOSURE)).toBeOnTheScreen();
    expect(screen.queryByTestId("design-working")).toBeNull();

    activate("view-add");
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(posts("/api/apps/home/views")[0].body).toEqual({ title: "Monthly spend", config: CONFIG });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: qk.app("home") });
    expect(screen.getByTestId("view-added")).toBeOnTheScreen();
    expect(Haptics.notificationAsync).toHaveBeenLastCalledWith(Haptics.NotificationFeedbackType.Success);
  });

  it("says why a design failed in the server's words, and lets the person try again", async () => {
    designReply = () => json(429, { error: "Too many designs. Try again in a minute.", retryAfter: 60 });
    mount(<DesignViewBox slug="home" onClose={jest.fn()} />);
    fireEvent.changeText(screen.getByTestId("design-input"), "bills by status");
    activate("design-create");
    expect(await screen.findByTestId("design-error")).toHaveTextContent("Too many designs. Try again in a minute.");
    expect(screen.queryByTestId("view-preview")).toBeNull();

    designReply = () => json(200, VIEW);
    activate("design-create");
    expect(await screen.findByTestId("view-preview-card")).toBeOnTheScreen();
    expect(screen.queryByTestId("design-error")).toBeNull();
  });

  it("closes from its button", () => {
    const onClose = jest.fn();
    mount(<DesignViewBox slug="home" onClose={onClose} />);
    activate("design-close");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("view preview", () => {
  it("keeps the sheet open and says so when the view cannot be added", async () => {
    fetchMock.mockImplementation(async () => json(400, { error: "That view does not fit this app any more." }));
    const onAdded = jest.fn();
    mount(<ViewPreview view={{ ...VIEW, example: false }} slug="home" onAdded={onAdded} />);
    expect(screen.getByText("Drawn with your entries.")).toBeOnTheScreen();
    activate("view-add");
    expect(await screen.findByText("That view does not fit this app any more.")).toBeOnTheScreen();
    expect(onAdded).not.toHaveBeenCalled();
    expect(screen.getByTestId("view-add")).toBeOnTheScreen();
  });

  it("says a retired code view can no longer be drawn", () => {
    mount(<ViewPreview view={{ ...VIEW, kind: "code" }} slug="home" />);
    expect(screen.getByText("This view was made with a design mode that is no longer available.")).toBeOnTheScreen();
    expect(screen.queryByTestId("view-add")).toBeNull();
  });

  it("draws a view with a block kind this build does not know as a Problem, not a crash", () => {
    const future = { ...VIEW, config: { ...CONFIG, blocks: [{ type: "sparkline" }] } } as unknown as DesignedView;
    mount(<ViewPreview view={future} slug="home" />);
    expect(screen.getByText(/cannot draw \(sparkline\)/)).toBeOnTheScreen();
  });
});
