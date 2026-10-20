import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import AppsScreen from "../../app/(tabs)/apps/all_apps";
import { BuildAppButton, FOLD_MS } from "@/features/apps/BuildAppButton";
import { useApps } from "@/lib/api/queries/apps";
import { useTemplates } from "@/lib/api/queries/templates";
import { useSession } from "@/lib/auth/session";

const mockPush = jest.fn();
// Focus is driven by hand: the latest focus callback is kept so a test can blur (its cleanup) and refocus.
let mockOnFocus: (() => void | (() => void)) | null = null;
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    mockOnFocus = effect;
  },
}));
// Edit mode (useEditMode) reaches the API client; the client's auth is not under test here.
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: jest.fn(() => ({ state: "ready" })) }));
jest.mock("@/lib/api/queries/apps", () => ({
  useApps: jest.fn(),
  useRefreshApps: () => ({ refreshing: false, refresh: jest.fn() }),
  useRemoveApp: () => ({ mutate: jest.fn() }),
}));
jest.mock("@/lib/api/queries/templates", () => ({ useTemplates: jest.fn() }));

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };

const field = (label: string, i: number) => ({
  id: `f${i}`,
  key: label.toLowerCase(),
  label,
  type: "text",
  options: null,
  required: false,
  description: "",
  position: i,
});

const app = (slug: string, name: string, color: string | null, icon: string | null) => ({
  id: `id-${slug}`,
  slug,
  name,
  description: "",
  color,
  themed: true,
  icon,
  iconColor: null,
  createdAt: "2026-10-01T00:00:00Z",
  collections: [
    {
      id: `c-${slug}`,
      appId: `id-${slug}`,
      key: "main",
      label: `${name} log`,
      description: "",
      dateFieldKey: null,
      position: 0,
      createdAt: "2026-10-01T00:00:00Z",
      fields: ["Date", "Item", "Amount", "Note", "Extra"].map(field),
    },
  ],
});

const template = (slug: string, name: string, isDefault = true) => ({
  slug,
  name,
  description: `${name} description`,
  starter: false,
  icon: null,
  isDefault,
});

const query = (data: unknown, extra: Record<string, unknown> = {}) => ({
  data,
  isPending: data === undefined && !extra.isError,
  isError: false,
  refetch: jest.fn(),
  ...extra,
});

const show = () =>
  render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <AppsScreen />
    </SafeAreaProvider>,
  );

beforeEach(() => {
  mockPush.mockReset();
  (useSession as jest.Mock).mockReturnValue({ state: "ready" });
});

describe("Apps grid", () => {
  it("shows one labelled button per app, and opens the app on press", () => {
    (useApps as jest.Mock).mockReturnValue(
      query({
        apps: [
          app("spending", "Spending", "green", "wallet"),
          app("gym", "Gym", null, "dumbbell"),
          app("reads", "Reading", "purple", null),
        ],
      }),
    );
    (useTemplates as jest.Mock).mockReturnValue(query(undefined));
    show();
    for (const name of ["Spending", "Gym", "Reading"]) expect(screen.getByRole("button", { name })).toBeOnTheScreen();
    expect(screen.queryByText("Start with a template")).toBeNull();
    // The window shows the first four columns only.
    expect(screen.getAllByText("Amount")).toHaveLength(3);
    expect(screen.queryByText("Extra")).toBeNull();
    // No app icon on the cards: the window and the name are the app's identity.
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    fireEvent.press(screen.getByRole("button", { name: "Gym" }));
    expect(mockPush).toHaveBeenCalledWith("/apps/gym");
  });

  it("with no apps, lists the featured templates and opens Build with one picked", () => {
    (useApps as jest.Mock).mockReturnValue(query({ apps: [] }));
    (useTemplates as jest.Mock).mockReturnValue(
      query({
        templates: [
          template("expense-tracker", "Expense tracker"),
          template("todo-list", "To-dos"),
          template("gym-dashboard", "Gym"),
          template("wedding-budget", "Wedding budget", false),
        ],
        mine: [],
      }),
    );
    show();
    expect(screen.getByText("Start with a template")).toBeOnTheScreen();
    // Only the featured six, in their order: a hidden default and a community template are left out.
    expect(screen.getAllByTestId(/^starter-/).map((n) => n.props.testID)).toEqual([
      "starter-gym-dashboard",
      "starter-todo-list",
    ]);
    expect(screen.queryByText("Expense tracker")).toBeNull();
    expect(screen.queryByText("Wedding budget")).toBeNull();
    expect(screen.getByRole("button", { name: "Browse All Templates" })).toBeOnTheScreen();
    // Starters fill their row like the apps grid: flex columns, not a fixed percentage width.
    expect(screen.getByTestId("starter-todo-list")).toHaveStyle({ flex: 1 });
    // Starters show their name and description, no icon.
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    fireEvent.press(screen.getByRole("button", { name: "To-dos" }));
    expect(mockPush).toHaveBeenCalledWith("/build?template=todo-list");
  });

  it("shows a skeleton while loading and a retry banner on error", () => {
    (useTemplates as jest.Mock).mockReturnValue(query(undefined));
    (useApps as jest.Mock).mockReturnValue(query(undefined));
    show();
    expect(screen.getByTestId("apps-loading")).toBeOnTheScreen();

    const refetch = jest.fn();
    (useApps as jest.Mock).mockReturnValue(query(undefined, { isError: true, isPending: false, refetch }));
    show();
    expect(screen.getByText("Your apps did not load")).toBeOnTheScreen();
    fireEvent.press(screen.getByRole("button", { name: "Try Again" }));
    expect(refetch).toHaveBeenCalled();
  });
});

describe("Build App button", () => {
  it("opens Build and survives its fold", () => {
    jest.useFakeTimers();
    render(<BuildAppButton />);
    act(() => void mockOnFocus?.());
    expect(screen.getByText("Build App")).toBeOnTheScreen();
    act(() => jest.advanceTimersByTime(FOLD_MS + 400));
    fireEvent.press(screen.getByRole("button", { name: "Build App" }));
    expect(mockPush).toHaveBeenCalledWith("/build");
    jest.useRealTimers();
  });

  it("spells itself out again each time Apps comes back into focus", () => {
    jest.useFakeTimers();
    render(<BuildAppButton />);
    expect(screen.getByText("Build App")).toBeOnTheScreen();

    let blur: void | (() => void);
    act(() => void (blur = mockOnFocus?.()));
    act(() => jest.advanceTimersByTime(FOLD_MS - 1));
    expect(screen.getByText("Build App")).toBeOnTheScreen();
    act(() => jest.advanceTimersByTime(1));
    expect(screen.queryByText("Build App")).toBeNull();
    expect(screen.getByRole("button", { name: "Build App" })).toBeOnTheScreen();

    // Logs -> Apps: unfolds and folds again without remounting.
    act(() => void (blur = mockOnFocus?.()));
    expect(screen.getByText("Build App")).toBeOnTheScreen();

    // Apps -> Logs before the fold: the pending fold is cancelled.
    act(() => blur?.());
    act(() => jest.advanceTimersByTime(FOLD_MS * 2));
    expect(screen.getByText("Build App")).toBeOnTheScreen();
    jest.useRealTimers();
  });

  it("animates the fold with transform and opacity only", () => {
    render(<BuildAppButton />);
    const { exiting } = screen.getByTestId("build-app-label").props as { exiting?: unknown };
    expect(typeof exiting).toBe("function");
    const { initialValues, animations } = (exiting as () => { initialValues: object; animations: object })();
    expect(Object.keys(initialValues).sort()).toEqual(["opacity", "transform"]);
    expect(Object.keys(animations).sort()).toEqual(["opacity", "transform"]);
  });
});
