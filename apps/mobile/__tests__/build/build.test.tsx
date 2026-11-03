import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { TemplateSpec } from "@storelah/shared/templates/spec";

import BuildLayout from "../../app/build/_layout";
import BuildIndexScreen from "../../app/build/index";
import BuildModelScreen from "../../app/build/model";
import BuildPreviewScreen from "../../app/build/preview/[slug]";

import { BuildScreen } from "@/features/build/BuildScreen";
import { ModelList, ModelPickerButton } from "@/features/build/ModelPicker";
import { BuildPreview } from "@/features/build/Preview";
import { Prompt, sendable } from "@/features/build/Prompt";
import type { Template } from "@/features/templates/preview";
import { qk } from "@/lib/api/queries/keys";
import { useSession } from "@/lib/auth/session";
import { kv } from "@/lib/kv";
import { isStale, useBuildModelStore } from "@/store/build-model";
import { useBuildPick } from "@/store/build-pick";

// Storelah's seeded templates (the web's src/lib/templates/defaults.ts, whose imports are type-only), required so the
// app's type-check does not follow the web's "@/" paths.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DEFAULT_TEMPLATES } = require("../../../../src/lib/templates/defaults") as {
  DEFAULT_TEMPLATES: { slug: string; name: string; spec: TemplateSpec }[];
};

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: jest.fn(() => ({ state: "ready" })) }));
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockDismissTo = jest.fn();
const mockReplaceParams = jest.fn();
/** Build's own route and its navigation, the same objects every render as React Navigation keeps them. */
const mockNavigation = { replaceParams: mockReplaceParams };
const mockRoute: { key: string; name: string; params?: Record<string, string> } = { key: "index-1", name: "index" };
const mockScreen = jest.fn((_props: { name: string; options?: Record<string, unknown> }) => null);
jest.mock("expo-router", () => {
  const Stack = ({ children }: { children?: ReactNode }) => children ?? null;
  Stack.Screen = (props: { name: string; options?: Record<string, unknown> }) => mockScreen(props);
  return {
    Stack,
    Redirect: () => null,
    useLocalSearchParams: () => ({ slug: "exercise" }),
    useIsFocused: () => true,
    useNavigation: () => mockNavigation,
    useRoute: () => mockRoute,
    useRouter: () => ({ push: mockPush, back: mockBack, dismissTo: mockDismissTo, canGoBack: () => true }),
  };
});

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const pathOf = (url: unknown) => String(url).replace(/^https?:\/\/[^/]+/, "");
const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => `${(init as RequestInit | undefined)?.method ?? "GET"} ${pathOf(url)}`);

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

const gym = template({
  slug: "exercise",
  name: "Gym log",
  story: "Joe trains four days a week.",
  examples: ["Squat 3x8 at 80"],
});
const todo = template({ slug: "todo-list", name: "To-do list", starter: true, category: "habits" });
const community = template({ slug: "budget", name: "Budget", isDefault: false, authorName: "Ada" });
/** Listed nowhere Build reads: only its own read finds it. */
const elsewhere = template({ slug: "my-gym", name: "My gym", isDefault: false, authorName: "Ada" });
const MODELS = {
  models: ["qwen3.8-max", "qwen3.8-flash", "glm-5.3"],
  default: "qwen3.8-max",
  quotas: [
    { id: "qwen3.8-max", used: 250_000, left: 0.75, exhausted: false },
    { id: "qwen3.8-flash", used: 900_000, left: 0.1, exhausted: false },
  ],
};

/** The backend as Build reads it; `over` answers a path first. */
function serve(over: Record<string, () => Response> = {}) {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const path = pathOf(url);
    const method = init?.method ?? "GET";
    const key = `${method} ${path}`;
    if (over[key]) return over[key]();
    if (path === "/api/templates?detail=1") return json(200, { templates: [community, gym, todo], mine: [] });
    if (path === "/api/models") return json(200, MODELS);
    if (method === "POST" && path.endsWith("/adopt")) return json(200, { slug: "gym-2", name: "Gym log" });
    const one = [gym, todo, community, elsewhere].find((t) => path === `/api/templates/${t.slug}`);
    if (one) return json(200, { template: one, warnings: [] });
    return json(404, { error: "Not found" });
  });
}

const METRICS = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, left: 0, right: 0, bottom: 34 } };

let client: QueryClient;
const wrap = (node: ReactNode) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <QueryClientProvider client={client}>{node}</QueryClientProvider>
  </SafeAreaProvider>
);
function show(node: ReactNode) {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  return render(wrap(node));
}

beforeEach(() => {
  fetchMock.mockReset();
  mockPush.mockClear();
  mockBack.mockClear();
  mockDismissTo.mockClear();
  mockReplaceParams.mockClear();
  mockRoute.params = undefined;
  (useSession as jest.Mock).mockReturnValue({ state: "ready" });
  useBuildPick.setState({ picked: null, mode: "choose" });
  useBuildModelStore.setState({ saved: null });
});
afterEach(() => client?.clear());

describe("routes", () => {
  /** Build's screens as its layout registers them, by name, with their options. */
  function registered() {
    mockScreen.mockClear();
    show(<BuildLayout />).unmount();
    return Object.fromEntries(mockScreen.mock.calls.map(([p]) => [p.name, p.options ?? {}]));
  }

  it("puts Build outside the tabs, so the tab bar is hidden there, with its preview and model as sheets", () => {
    for (const route of [BuildIndexScreen, BuildModelScreen, BuildPreviewScreen]) expect(typeof route).toBe("function");
    // No Build route inside the tab shell.
    const tabsBuild = "../../app/(tabs)/build/index";
    expect(() => require(tabsBuild)).toThrow();
    const options = registered();
    expect(Object.keys(options)).toEqual(["index", "preview/[slug]", "model"]);
    expect(options["preview/[slug]"]).toMatchObject({
      presentation: "formSheet",
      sheetAllowedDetents: [1],
      headerShown: false,
    });
    expect(options.model).toMatchObject({
      presentation: "formSheet",
      sheetAllowedDetents: [0.6, 1],
      headerShown: false,
    });
  });

  it("draws the sheets' grabber on iOS only", () => {
    // jest-expo runs as iOS.
    let options = registered();
    expect(options["preview/[slug]"]).toMatchObject({ sheetGrabberVisible: true });
    expect(options.model).toMatchObject({ sheetGrabberVisible: true });
    const android = jest.replaceProperty(Platform, "OS", "android");
    try {
      options = registered();
      expect(options["preview/[slug]"]).toMatchObject({ sheetGrabberVisible: false });
      expect(options.model).toMatchObject({ sheetGrabberVisible: false });
    } finally {
      android.restore();
    }
  });
});

describe("pick grid", () => {
  it("lists Storelah's featured templates in their order, and opens a card's preview", async () => {
    serve();
    show(<BuildScreen />);
    expect(screen.getByTestId("build-pick-loading", { includeHiddenElements: true })).toBeTruthy();
    await screen.findByText("To-do list");
    expect(screen.getByText("Gym log")).toBeOnTheScreen();
    expect(screen.queryByText("Budget")).toBeNull();
    const names = screen.getAllByTestId(/^template-card-/).map((n) => n.props.testID);
    expect(names).toEqual(["template-card-todo-list", "template-card-exercise"]);
    fireEvent.press(screen.getByTestId("template-card-exercise"));
    expect(mockPush).toHaveBeenCalledWith("/build/preview/exercise");
    fireEvent.press(screen.getByTestId("build-browse"));
    expect(mockPush).toHaveBeenCalledWith("/templates");
  });

  it("rings the picked card and offers Create App and Customise; ✕ un-picks", async () => {
    serve();
    useBuildPick.setState({ picked: { slug: "exercise", name: "Gym log" }, mode: "choose" });
    show(<BuildScreen />);
    await screen.findByTestId("build-pick-picked-exercise");
    expect(screen.getByTestId("build-chosen")).toBeOnTheScreen();
    expect(screen.getByLabelText("Gym log (picked), Track it, by Storelah, verified, 12 uses")).toBeOnTheScreen();
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    fireEvent.press(screen.getByTestId("build-chosen-preview"));
    expect(mockPush).toHaveBeenCalledWith("/build/preview/exercise");
    fireEvent.press(screen.getByTestId("build-unpick"));
    await waitFor(() => expect(screen.queryByTestId("build-chosen")).toBeNull());
    expect(useBuildPick.getState().picked).toBeNull();
  });

  it("opens with the ?template= pick from the list, else read on its own, then takes the param off", async () => {
    serve();
    mockRoute.params = { template: "budget", c: "chat-1" };
    const view = show(<BuildScreen template="budget" />);
    await screen.findByTestId("build-chosen");
    expect(useBuildPick.getState().picked).toEqual({ slug: "budget", name: "Budget" });
    expect(calls()).not.toContain("GET /api/templates/budget");
    // Applied, the param comes off (on the next frame), so the next /build?template=budget into this one Build is a
    // change (build-singular.test.tsx); the route's other params stay.
    await waitFor(() => expect(mockReplaceParams).toHaveBeenCalledWith({ c: "chat-1" }));
    expect(mockReplaceParams).toHaveBeenCalledTimes(1);
    view.unmount();
    mockReplaceParams.mockClear();
    mockRoute.params = { template: "my-gym" };
    show(<BuildScreen template="my-gym" />);
    await screen.findByTestId("build-chosen");
    expect(useBuildPick.getState().picked).toEqual({ slug: "my-gym", name: "My gym" });
    expect(calls()).toContain("GET /api/templates/my-gym");
    await waitFor(() => expect(mockReplaceParams).toHaveBeenCalledWith({}));
  });

  it("picks nothing for a template it cannot find", async () => {
    serve();
    show(<BuildScreen template="gone" />);
    await screen.findByText("To-do list");
    await waitFor(() => expect(calls()).toContain("GET /api/templates/gone"));
    await waitFor(() => expect(client.getQueryState(qk.template("gone"))?.status).toBe("error"));
    expect(useBuildPick.getState().picked).toBeNull();
    expect(mockReplaceParams).not.toHaveBeenCalled();
  });

  it("says so when Storelah has none of its own to offer", async () => {
    serve({ "GET /api/templates?detail=1": () => json(200, { templates: [community], mine: [] }) });
    show(<BuildScreen />);
    expect(await screen.findByText("No templates yet. Browse All for more.")).toBeOnTheScreen();
    expect(screen.queryByTestId("build-pick-loading", { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByText("Budget")).toBeNull();
    expect(screen.getByTestId("build-browse")).toBeOnTheScreen();
  });

  it("forgets the pick when Build closes", async () => {
    serve();
    useBuildPick.setState({ picked: { slug: "exercise", name: "Gym log" }, mode: "choose" });
    const view = show(<BuildScreen />);
    await screen.findByTestId("build-chosen");
    view.unmount();
    expect(useBuildPick.getState().picked).toBeNull();
  });
});

describe("adopt", () => {
  it("makes the app as it is, then closes Build into the new app", async () => {
    serve();
    useBuildPick.setState({ picked: { slug: "exercise", name: "Gym log" }, mode: "choose" });
    show(<BuildScreen />);
    fireEvent.press(await screen.findByTestId("build-create"));
    expect(await screen.findByText("Making your app from Gym log")).toBeOnTheScreen();
    // Read as one element, in the words on screen.
    expect(screen.getByTestId("build-adopt-working").props).toMatchObject({
      accessible: true,
      accessibilityLabel: "Building your app. Making your app from Gym log",
    });
    expect(screen.getByText("Building your app")).toBeOnTheScreen();
    // While it is made, the grid and its empty line give way.
    expect(screen.queryByTestId("build-pick-empty")).toBeNull();
    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledWith("/apps/gym-2"));
    expect(calls()).toContain("POST /api/templates/exercise/adopt");
  });

  it("says why it could not, tries again, or goes back to the grid", async () => {
    serve({ "POST /api/templates/exercise/adopt": () => json(400, { error: "You already have 20 apps." }) });
    useBuildPick.setState({ picked: { slug: "exercise", name: "Gym log" }, mode: "choose" });
    show(<BuildScreen />);
    fireEvent.press(await screen.findByTestId("build-create"));
    await screen.findByText("You already have 20 apps.");
    expect(mockDismissTo).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText("Try Again"));
    await waitFor(() => expect(calls().filter((c) => c === "POST /api/templates/exercise/adopt")).toHaveLength(2));
    await screen.findByText("You already have 20 apps.");
    fireEvent.press(screen.getByTestId("build-adopt-other"));
    await screen.findByText("To-do list");
    expect(useBuildPick.getState().picked).toBeNull();
  });

  it("lets a read-only session look but not make an app", async () => {
    (useSession as jest.Mock).mockReturnValue({ state: "readOnly" });
    serve();
    useBuildPick.setState({ picked: { slug: "exercise", name: "Gym log" }, mode: "customise" });
    show(<BuildScreen />);
    await screen.findByTestId("build-pick-picked-exercise");
    expect(screen.getByTestId("read-only-notice")).toBeOnTheScreen();
    expect(screen.getByTestId("build-chosen")).toBeOnTheScreen();
    expect(screen.queryByTestId("build-prompt")).toBeNull();
    expect(screen.getByTestId("build-create")).toBeDisabled();
    expect(screen.getByTestId("build-customise")).toBeDisabled();
  });
});

describe("preview sheet", () => {
  it("shows the template and picks it to choose, or to customise", async () => {
    serve();
    show(<BuildPreview slug="exercise" />);
    await screen.findByText("Gym log");
    // Picking what to build, it shows what the new app stores and shows; the template's own page tells the story.
    expect(screen.getByText("Good for")).toBeOnTheScreen();
    expect(screen.getByText("What you'll store")).toBeOnTheScreen();
    expect(screen.getByText("What you'll see")).toBeOnTheScreen();
    expect(screen.queryByText("Joe trains four days a week.")).toBeNull();
    expect(screen.queryByText("Say it like this")).toBeNull();
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    expect(screen.getByText("Shown with sample entries")).toBeOnTheScreen();
    fireEvent.press(screen.getByTestId("build-preview-use"));
    expect(useBuildPick.getState()).toMatchObject({
      picked: { slug: "exercise", name: "Gym log" },
      mode: "choose",
    });
    expect(mockBack).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByTestId("build-preview-customise"));
    expect(useBuildPick.getState().mode).toBe("customise");
    expect(mockBack).toHaveBeenCalledTimes(2);
  });

  it("keeps both ways off while it loads and for a template that is not available", async () => {
    serve();
    show(<BuildPreview slug="gone" />);
    expect(screen.getByTestId("build-preview-loading")).toBeOnTheScreen();
    fireEvent.press(screen.getByTestId("build-preview-use"));
    await screen.findByTestId("build-preview-missing");
    fireEvent.press(screen.getByTestId("build-preview-customise"));
    expect(mockBack).not.toHaveBeenCalled();
    expect(useBuildPick.getState().picked).toBeNull();
    // Its "x" is the visible way back when neither way on is open.
    fireEvent.press(screen.getByTestId("build-preview-close"));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(useBuildPick.getState().picked).toBeNull();
  });

  it("tries again after a failed load", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    show(<BuildPreview slug="exercise" />);
    await screen.findByTestId("build-preview-error");
    serve();
    fireEvent.press(screen.getByText("Try Again"));
    await screen.findByText("Gym log");
  });
});

describe("a template with setup", () => {
  const setupSpec = {
    ...DEFAULT_TEMPLATES[0].spec,
    setup: {
      steps: [{ id: "salary", kind: "money", answer: "salary", title: "What's your salary?", min: 500, max: 100000 }],
    },
  } as TemplateSpec;

  it("has one way on from its preview: into setup, with no pick and no Customise", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(qk.template("expenses"), {
      template: {
        slug: "expenses",
        name: "Expenses",
        spec: setupSpec,
        status: "published",
        isMine: false,
        goodFor: "",
        description: "",
        adoptCount: 0,
        isDefault: true,
        authorName: "Storelah",
        updatedAt: "2026-11-03",
      },
      warnings: [],
    });
    render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 402, height: 874 },
          insets: { top: 62, bottom: 34, left: 0, right: 0 },
        }}
      >
        <QueryClientProvider client={client}>
          <BuildPreview slug="expenses" />
        </QueryClientProvider>
      </SafeAreaProvider>,
    );
    fireEvent.press(await screen.findByTestId("build-preview-setup"));
    expect(screen.queryByTestId("build-preview-customise")).toBeNull();
    expect(mockBack).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith("/setup/expenses/salary");
    expect(useBuildPick.getState().picked).toBeNull();
  });
});

describe("prompt", () => {
  const picked = { slug: "exercise", name: "Gym log" };

  it("sends the trimmed words once there are some, then clears the box", async () => {
    serve();
    const onSend = jest.fn();
    show(<Prompt picked={picked} onSend={onSend} />);
    const input = screen.getByTestId("build-prompt-input");
    expect(input.props.maxLength).toBe(4000);
    fireEvent.press(screen.getByTestId("build-prompt-send"));
    fireEvent.changeText(input, "   ");
    fireEvent.press(screen.getByTestId("build-prompt-send"));
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.changeText(input, "  Three gym days a week  ");
    fireEvent.press(screen.getByTestId("build-prompt-send"));
    expect(onSend).toHaveBeenCalledWith("Three gym days a week");
    // Uncontrolled: the box is cleared through its ref and send turns off again until a new word.
    expect(input.props.defaultValue).toBe("");
    expect(screen.getByTestId("build-prompt-send").props.accessibilityState).toMatchObject({ disabled: true });
    fireEvent.press(screen.getByTestId("build-prompt-send"));
    expect(onSend).toHaveBeenCalledTimes(1);
    await screen.findByTestId("build-model-button");
  });

  it("keeps send off without a chat or while a reply runs, and un-picks from the chip", async () => {
    serve();
    const onUnpick = jest.fn();
    const onSend = jest.fn();
    const view = show(<Prompt picked={picked} onUnpick={onUnpick} />);
    fireEvent.changeText(screen.getByTestId("build-prompt-input"), "Hello");
    fireEvent.press(screen.getByTestId("build-prompt-send"));
    fireEvent.press(screen.getByTestId("build-prompt-unpick"));
    expect(onUnpick).toHaveBeenCalled();
    view.rerender(wrap(<Prompt picked={picked} onSend={onSend} busy />));
    fireEvent.press(screen.getByTestId("build-prompt-send"));
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByTestId("build-prompt-unpick")).toBeNull();
    expect(sendable(" a ")).toBe("a");
    expect(sendable(" ")).toBeNull();
    await screen.findByTestId("build-model-button");
  });

  it("comes up on Customise with the template chip, and gives way on ✕", async () => {
    serve();
    useBuildPick.setState({ picked, mode: "customise" });
    show(<BuildScreen />);
    await screen.findByTestId("build-prompt");
    expect(screen.queryByTestId("build-chosen")).toBeNull();
    expect(screen.getByTestId("build-prompt-template")).toBeOnTheScreen();
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    await screen.findByTestId("build-model-button");
    fireEvent.press(screen.getByTestId("build-prompt-unpick"));
    await waitFor(() => expect(screen.queryByTestId("build-prompt")).toBeNull());
  });
});

describe("model picker", () => {
  it("names the default model and its quota, and opens the list", async () => {
    serve();
    show(<ModelPickerButton />);
    const button = await screen.findByTestId("build-model-button");
    expect(screen.getByText("Qwen3.8 Max")).toBeOnTheScreen();
    expect(screen.getByText("75.0%")).toBeOnTheScreen();
    expect(button.props.accessibilityLabel).toBe("Model: Qwen3.8 Max, 75.0% of free quota left");
    fireEvent.press(button);
    expect(mockPush).toHaveBeenCalledWith("/build/model");
  });

  it("lists the offered models by provider and remembers a pick on this device", async () => {
    serve();
    show(<ModelList />);
    await screen.findByText("Qwen3.8 Flash");
    expect(screen.getByText("QWEN")).toBeOnTheScreen();
    expect(screen.getByText("GLM")).toBeOnTheScreen();
    expect(screen.getByText("Reasons first · slower")).toBeOnTheScreen();
    expect(screen.getByText("Fastest · 900k of 1M used")).toBeOnTheScreen();
    expect(screen.getByTestId("build-model-qwen3.8-max").props.accessibilityState).toMatchObject({ checked: true });
    fireEvent.press(screen.getByTestId("build-model-qwen3.8-flash"));
    expect(kv.get("storelah:buildModel")).toBe("qwen3.8-flash");
    expect(useBuildModelStore.getState().saved).toBe("qwen3.8-flash");
    expect(mockBack).toHaveBeenCalled();
  });

  it("closes from its x without changing the model", async () => {
    serve();
    show(<ModelList />);
    await screen.findByText("Qwen3.8 Flash");
    fireEvent.press(screen.getByTestId("build-model-close"));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(useBuildModelStore.getState().saved).toBeNull();
  });

  it("forgets a saved model an admin has switched off, and hides when none is offered", async () => {
    useBuildModelStore.setState({ saved: "kimi-k3" });
    serve();
    const view = show(<ModelPickerButton />);
    await screen.findByText("Qwen3.8 Max");
    await waitFor(() => expect(useBuildModelStore.getState().saved).toBeNull());
    view.unmount();
    serve({ "GET /api/models": () => json(200, { models: [], default: null, quotas: [] }) });
    show(<ModelPickerButton />);
    await waitFor(() => expect(client.getQueryState(["models"])?.status).toBe("success"));
    expect(screen.queryByTestId("build-model-button")).toBeNull();
  });

  it("lists only the models this release knows, in picker order", async () => {
    serve({ "GET /api/models": () => json(200, { ...MODELS, models: ["glm-5.3", "new-model", "qwen3.8-max"] }) });
    show(<ModelList />);
    await screen.findByText("GLM-5.3");
    const rows = screen.getAllByTestId(/^build-model-(?!list$|close$)/).map((n) => n.props.testID);
    expect(rows).toEqual(["build-model-qwen3.8-max", "build-model-glm-5.3"]);
    expect(screen.queryByText("new-model")).toBeNull();
  });

  it("calls a saved pick stale only once the offer has loaded without it", () => {
    expect(isStale(undefined, "x")).toBe(false);
    expect(isStale(MODELS, "qwen3.8-max")).toBe(false);
    expect(isStale(MODELS, "kimi-k3")).toBe(true);
  });
});
