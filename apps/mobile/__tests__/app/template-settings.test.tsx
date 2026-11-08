// Settings and Connect Claude on a fixed template (`poc.html` settingsView, SHEETS.connect): no column tools, and the
// connection's state comes from the account's connections.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ConnectSheet } from "@/features/app/ConnectSheet";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { TemplateSettings } from "@/features/structure/TemplateSettings";
import type { AppBundle } from "@/lib/api/queries/apps";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
const mockApiFetch = jest.fn();
jest.mock("@/lib/api/client", () => {
  const real = jest.requireActual("@/lib/api/client");
  return {
    ...real,
    apiFetch: (...args: unknown[]) => mockApiFetch(...args),
    apiPost: (path: string, json: unknown) => mockApiFetch(path, { method: "POST", body: JSON.stringify(json) }),
  };
});
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));

const claude = (over: Record<string, unknown> = {}) => ({
  clientId: "c1",
  name: "Claude",
  host: "claude.ai",
  allows: ["Read your apps and entries", "Add and change your entries"],
  connectedAt: null,
  lastUsedAt: null,
  ...over,
});

function draw(node: React.ReactElement, connections: unknown[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockApiFetch.mockImplementation(async (path: string) => {
    if (path.includes("/api/connections/disconnect")) return { disconnected: true };
    if (path.includes("/api/connections")) return { connections, activity: [] };
    if (path.includes("/api/templates/")) return { template: { name: "Expenses" } };
    return {};
  });
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </SafeAreaProvider>,
  );
}

const bundle = {
  app: { slug: "expenses", name: "Duit", templateSlug: "finance", config: { engine: {}, layout: { fixed: true } } },
  collections: [],
  components: [],
} as unknown as AppBundle;

beforeEach(() => {
  jest.clearAllMocks();
  useFlowToast.getState().clear();
});

describe("Settings on a fixed template", () => {
  // poc.html v68 tdSettingsView: Work and Personal with how many each holds, Claude, and what it was made from.
  it("on To-do, lists Work and Personal with their counts and whether Claude is connected", async () => {
    const todo = {
      app: {
        slug: "todo",
        name: "To-do",
        templateSlug: "todo",
        config: { layout: { fixed: true, lists: ["work", "personal"] } },
      },
      collections: [
        { key: "work", label: "Work", recordCount: 16 },
        { key: "personal", label: "Personal", recordCount: 1 },
      ],
      components: [],
    } as unknown as AppBundle;
    draw(<TemplateSettings bundle={todo} canEdit />);
    expect(screen.getByLabelText("Work, 16 to-dos")).toBeTruthy();
    expect(screen.getByLabelText("Personal, 1 to-do")).toBeTruthy();
    expect(await screen.findByLabelText("Claude, Not connected")).toBeTruthy();
    expect(screen.queryByTestId("settings-change")).toBeNull();
    expect(screen.getByLabelText("Name, To-do")).toBeTruthy();
  });

  it("offers Change your numbers, says what it was made from, and keeps rename and delete", async () => {
    draw(<TemplateSettings bundle={bundle} canEdit />);
    expect(await screen.findByLabelText("Made from, Expenses template")).toBeTruthy();
    fireEvent.press(screen.getByTestId("settings-change"));
    expect(mockPush).toHaveBeenCalledWith("/numbers/expenses");
    expect(screen.getByLabelText("Name, Duit")).toBeTruthy();
    expect(screen.getAllByText(/Delete/).length).toBeGreaterThan(0);
    expect(screen.queryByText("Components")).toBeNull();
    expect(screen.queryByTestId("structure-view")).toBeNull();
  });

  it("a read-only session can't change anything", async () => {
    draw(<TemplateSettings bundle={bundle} canEdit={false} />);
    expect(await screen.findByLabelText("Made from, Expenses template")).toBeTruthy();
    expect(screen.queryByTestId("settings-change")).toBeNull();
    expect(screen.queryByTestId("structure-identity")).toBeNull();
  });
});

describe("Connect Claude", () => {
  it("not connected: Connect opens Claude's own dialog", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    const onClose = jest.fn();
    draw(<ConnectSheet name="Expenses" canEdit onClose={onClose} />);
    expect(await screen.findByText("Connect Claude")).toBeTruthy();
    expect(screen.getByText("Claude can read your Expenses and change your numbers when you ask.")).toBeTruthy();
    fireEvent.press(screen.getByTestId("connect-on"));
    expect(open.mock.calls[0][0]).toMatch(/^https:\/\/claude\.ai\/customize\/connectors/);
    expect(onClose).toHaveBeenCalled();
  });

  it("on To-do, says Claude can change your to-dos", async () => {
    draw(<ConnectSheet name="To-do" changes="your to-dos" canEdit onClose={jest.fn()} />);
    expect(await screen.findByText("Claude can read your To-do and change your to-dos when you ask.")).toBeTruthy();
  });

  it("connected: Disconnect ends it, by the existing route", async () => {
    const onClose = jest.fn();
    draw(<ConnectSheet name="Expenses" canEdit onClose={onClose} />, [claude()]);
    expect(await screen.findByText("Claude connected")).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByTestId("connect-off")));
    const call = mockApiFetch.mock.calls.find(([p]) => String(p).includes("disconnect"));
    expect(JSON.parse(call![1].body)).toEqual({ clientId: "c1" });
    expect(useFlowToast.getState().message).toBe("Claude disconnected");
  });

  it("a read-only connection says so, and several open Connected AIs", async () => {
    draw(<ConnectSheet name="Expenses" canEdit onClose={jest.fn()} />, [
      claude({ allows: ["Read your apps and entries"] }),
    ]);
    expect(await screen.findByText("Claude can read your Expenses.")).toBeTruthy();
    draw(<ConnectSheet name="Expenses" canEdit onClose={jest.fn()} />, [claude(), claude({ clientId: "c2" })]);
    const offs = await screen.findAllByTestId("connect-off");
    fireEvent.press(offs[offs.length - 1]);
    expect(mockPush).toHaveBeenCalledWith("/settings/connected-ais");
  });
});
