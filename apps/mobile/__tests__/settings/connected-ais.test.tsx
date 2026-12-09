import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert, Linking, StyleSheet, TurboModuleRegistry } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { ConnectionsResponse } from "@storelah/shared/api/contracts";
import { claudeConnectUrl, CONNECT_COPY } from "@storelah/shared/mcp/connected-ais";
import { mcpResourceUrl } from "@storelah/shared/mcp/scopes";

import { COPIED_MS, ConnectedAis, MCP_URL } from "@/features/profile/ConnectedAis";
import { PRODUCTION_API_URL, resolveApiUrl } from "@/lib/api/config";
import { copyText } from "@/lib/clipboard";
import { COLORS, ON_BRAND, ThemeInkProvider } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
const mockBack = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ back: mockBack, canGoBack: () => true, replace: jest.fn(), push: jest.fn() }),
}));
const METRICS = { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 59, left: 0, right: 0, bottom: 34 } };

const CLAUDE_CODE = "https://claude.ai/oauth/claude-code-client-metadata";

/** A fake server: GET /api/connections answers `state`; disconnect and clear change it, as the routes do. */
let state: ConnectionsResponse;
const requests: { method: string; path: string; body: unknown }[] = [];
const fetchMock = jest.fn(async (url: string, init: RequestInit = {}) => {
  const path = url.replace(/^https?:\/\/[^/]+/, "");
  const method = init.method ?? "GET";
  const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
  requests.push({ method, path, body });
  const json = (status: number, b: unknown) =>
    new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  if (path === "/api/apps") return json(200, { apps: [{ slug: "money", name: "Money", collections: [] }] });
  if (path === "/api/connections" && method === "GET") return json(200, state);
  if (path === "/api/connections/disconnect" && method === "POST") {
    state = { ...state, connections: state.connections.filter((c) => c.clientId !== body.clientId) };
    return json(200, { disconnected: true });
  }
  if (path === "/api/connections/activity" && method === "DELETE") {
    const cleared = state.activity.length;
    state = { ...state, activity: [] };
    return json(200, { cleared });
  }
  return json(404, { error: "Not found" });
});
globalThis.fetch = fetchMock as unknown as typeof fetch;

function connected(): ConnectionsResponse {
  return {
    connections: [
      {
        clientId: CLAUDE_CODE,
        name: "Claude Code",
        host: "claude.ai",
        allows: ["Read your apps and entries", "Add, change and delete entries"],
        connectedAt: "2026-10-23T06:15:00.000Z",
        lastUsedAt: "2026-10-23T08:02:00.000Z",
      },
    ],
    activity: [
      {
        id: "a1",
        clientName: "Claude Code",
        tool: "aggregate_entries",
        what: "Added up entries",
        appSlug: "money",
        ok: true,
        at: "2026-10-23T08:02:00.000Z",
      },
      {
        id: "a2",
        clientName: "Claude Code",
        tool: "get_entry",
        what: "Read an entry",
        appSlug: null,
        ok: false,
        at: "2026-10-23T08:01:00.000Z",
      },
    ],
  };
}

function show(readOnly = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Under the root's inks, as Settings draws it (app/settings/_layout.tsx).
  render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <QueryClientProvider client={client}>
        <ThemeInkProvider>
          <ConnectedAis readOnly={readOnly} />
        </ThemeInkProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  state = connected();
  requests.length = 0;
  fetchMock.mockClear();
});

// Board v127 `SCREENS.cais` (`.acp`): the page's own head as Settings', grey grouped cards, Connect Claude in the brand.
describe("Connected AIs' look", () => {
  it("has Settings' head: the round Back and the large title, under the status bar", async () => {
    show();
    expect(screen.getByRole("header", { name: "Connected AIs" })).toHaveStyle({
      fontFamily: "Geist-Bold",
      fontSize: 28,
      lineHeight: 34,
    });
    const page = screen.getByTestId("connected-ais-screen");
    expect(page.props.contentInsetAdjustmentBehavior).toBe("never");
    expect(StyleSheet.flatten(page.props.style)).toMatchObject({ marginTop: METRICS.insets.top });
    expect(StyleSheet.flatten(page.props.contentContainerStyle).paddingTop).toBe(0); // the head 4 under the bar, as Settings'
    fireEvent.press(screen.getByTestId("connected-ais-head-back"));
    expect(mockBack).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("connect-claude")).toBeOnTheScreen());
  });

  it("draws grey cards with no edge or shadow, Connect Claude in the brand blue, Connected Now in 600 20/26", async () => {
    state = { connections: [], activity: [] };
    show();
    await waitFor(() => expect(screen.getByTestId("connections-empty")).toBeOnTheScreen());
    const card = StyleSheet.flatten(screen.getByTestId("connections-empty").props.style);
    expect(card).toMatchObject({ backgroundColor: COLORS.surface, borderWidth: 0 });
    expect(card.boxShadow).toBeUndefined();
    expect(StyleSheet.flatten(screen.getByTestId("connect-claude").props.style)).toMatchObject({
      backgroundColor: COLORS.brand,
      minHeight: 48,
    });
    expect(screen.getByText("Connect Claude")).toHaveStyle({ color: ON_BRAND });
    expect(screen.getByText("Connected Now")).toHaveStyle({
      fontFamily: "Geist-SemiBold",
      fontSize: 20,
      lineHeight: 26,
    });
    expect(screen.getByText(CONNECT_COPY.claudePhone)).toHaveStyle({ fontSize: 13, lineHeight: 18 });
  });
});

describe("Connected AIs", () => {
  it("builds the link from the server this build talks to", () => {
    // A jest run is a development bundle without EXPO_PUBLIC_API_URL: the local dev server.
    expect(MCP_URL).toBe("http://localhost:3000/mcp");
  });

  it("opens Claude's add-connector dialog for the live server in a build pointed at it", () => {
    for (const base of [PRODUCTION_API_URL, resolveApiUrl({ envUrl: "https://www.storelah.com", isDev: true })])
      expect(claudeConnectUrl(mcpResourceUrl(base))).toBe(
        "https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=storelah&connectorUrl=https%3A%2F%2Fwww.storelah.com%2Fmcp",
      );
  });

  it("connects Claude on the web with the server's own link, and says so", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    show();
    await waitFor(() => expect(screen.getByTestId("connect-claude")).toBeOnTheScreen());
    expect(screen.getByText(CONNECT_COPY.claudePhone)).toBeOnTheScreen();
    expect(CONNECT_COPY.claudePhone).toMatch(/^Opens Claude on the web\./);
    // Round 97: the page opens on the board's words.
    expect(
      screen.getByText(
        "Ask Claude or ChatGPT about anything you keep here, like your spending or to-dos. You choose what each one can see and change.",
      ),
    ).toBeOnTheScreen();
    fireEvent.press(screen.getByTestId("connect-claude"));
    expect(open).toHaveBeenCalledWith(claudeConnectUrl(MCP_URL));
    expect(open.mock.calls[0]?.[0]).toContain("connectorUrl=http%3A%2F%2Flocalhost%3A3000%2Fmcp");
    open.mockRestore();
  });

  it("shows the link once, for ChatGPT and other apps, never naming the protocol", async () => {
    show();
    await waitFor(() => expect(screen.getByTestId("connect-url")).toBeOnTheScreen());
    expect(screen.getAllByText(MCP_URL)).toHaveLength(1);
    expect(screen.getByText(CONNECT_COPY.chatgpt)).toBeOnTheScreen();
    expect(screen.getByText(CONNECT_COPY.otherApps)).toBeOnTheScreen();
    expect(screen.queryByText(/\bMCP\b/)).toBeNull();
  });

  it("lists a connected app with its host, what it may do and its dates", async () => {
    show();
    await waitFor(() => expect(screen.getByTestId("connection-Claude Code")).toBeOnTheScreen());
    expect(screen.getByText(" · claude.ai")).toBeOnTheScreen();
    expect(screen.getByText("Read your apps and entries")).toBeOnTheScreen();
    expect(screen.getByText("Add, change and delete entries")).toBeOnTheScreen();
    // connectionWhen's words (the shared test pins them on a fixed day): days before yesterday read as the day alone.
    expect(screen.getByText(/^Connected 23 Oct( 2026)? · Last used 23 Oct( 2026)?$/)).toBeOnTheScreen();
  });

  it("asks once in place (no alert), then disconnects and shows the empty state", async () => {
    const alert = jest.spyOn(Alert, "alert");
    show();
    await waitFor(() => expect(screen.getByTestId("disconnect")).toBeOnTheScreen());
    fireEvent.press(screen.getByTestId("disconnect"));
    expect(alert).not.toHaveBeenCalled();
    expect(requests.some((r) => r.path === "/api/connections/disconnect")).toBe(false);
    // Keep goes back without sending anything.
    fireEvent.press(screen.getByTestId("disconnect-keep"));
    expect(screen.getByTestId("disconnect")).toBeOnTheScreen();
    fireEvent.press(screen.getByTestId("disconnect"));
    fireEvent.press(screen.getByTestId("disconnect-confirm"));
    await waitFor(() => expect(screen.getByTestId("connections-empty")).toBeOnTheScreen());
    expect(screen.getByText(CONNECT_COPY.none)).toBeOnTheScreen();
    expect(requests.find((r) => r.path === "/api/connections/disconnect")).toEqual({
      method: "POST",
      path: "/api/connections/disconnect",
      body: { clientId: CLAUDE_CODE },
    });
    alert.mockRestore();
  });

  it("names the app of each activity row, marks a failed call, and clears after asking once", async () => {
    show();
    await waitFor(() => expect(screen.getByTestId("activity-a1")).toBeOnTheScreen());
    expect(screen.getByText(" in Money")).toBeOnTheScreen();
    expect(screen.getByText(" (didn't work)")).toBeOnTheScreen();
    expect(screen.getByText(CONNECT_COPY.activityNote)).toBeOnTheScreen();
    fireEvent.press(screen.getByTestId("clear-activity"));
    expect(requests.some((r) => r.method === "DELETE")).toBe(false);
    fireEvent.press(screen.getByTestId("clear-confirm"));
    await waitFor(() => expect(screen.queryByTestId("activity-a1")).toBeNull());
    expect(requests.find((r) => r.method === "DELETE")?.path).toBe("/api/connections/activity");
  });

  it("lets a read-only session see everything and change nothing", async () => {
    show(true);
    await waitFor(() => expect(screen.getByTestId("connection-Claude Code")).toBeOnTheScreen());
    expect(screen.getByTestId("activity-a1")).toBeOnTheScreen();
    expect(screen.queryByTestId("disconnect")).toBeNull();
    expect(screen.queryByTestId("clear-activity")).toBeNull();
  });

  it("says when the list did not load, with the server's reason and a retry", async () => {
    fetchMock.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ error: "Something broke." }), {
          status: 500,
          headers: { "content-type": "application/json" },
        }),
    );
    show();
    await waitFor(() => expect(screen.getByTestId("connected-ais-error")).toBeOnTheScreen());
    expect(screen.getByText("Something broke.")).toBeOnTheScreen();
    fireEvent.press(screen.getByText("Try Again"));
    await waitFor(() => expect(screen.getByTestId("connect-claude")).toBeOnTheScreen());
  });
});

describe("Copy", () => {
  it("puts the link on the clipboard and says Copied for a moment", async () => {
    const setString = jest.fn();
    const get = jest
      .spyOn(TurboModuleRegistry, "get")
      .mockImplementation(((name: string) =>
        name === "Clipboard" ? { setString } : null) as typeof TurboModuleRegistry.get);
    jest.useFakeTimers();
    show();
    await waitFor(() => expect(screen.getByTestId("connect-copy")).toBeOnTheScreen());
    fireEvent.press(screen.getByTestId("connect-copy"));
    expect(setString).toHaveBeenCalledWith(MCP_URL);
    expect(screen.getByText("Copied")).toBeOnTheScreen();
    act(() => jest.advanceTimersByTime(COPIED_MS));
    expect(screen.getByText("Copy")).toBeOnTheScreen();
    jest.useRealTimers();
    get.mockRestore();
  });

  it("copies nothing, and says nothing was copied, where the platform has no clipboard", () => {
    const get = jest.spyOn(TurboModuleRegistry, "get").mockReturnValue(null);
    expect(copyText("x")).toBe(false);
    get.mockRestore();
  });
});
