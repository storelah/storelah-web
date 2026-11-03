import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Alert, Linking, StyleSheet } from "react-native";
import * as WebBrowser from "expo-web-browser";

import SettingsLayout from "../../app/settings/_layout";
import SettingsScreen from "../../app/settings/index";
import type { MeResponse } from "@storelah/shared/api/contracts";

import { ADMIN_URL } from "@/features/profile/Places";
import { HEADER_MATERIAL_DARK } from "@/features/shell/headers";
import { useMe } from "@/lib/api/queries/me";
import { useTemplates } from "@/lib/api/queries/templates";
import { authClient } from "@/lib/auth/client";
import { useSession, type SessionState } from "@/lib/auth/session";
import { registerOutbox, signOut } from "@/lib/auth/sign-out";
import { consentGivenAt, giveConsent } from "@/lib/consent";
import { kv } from "@/lib/kv";
import { COLORS, DARK_INK, DarkInkProvider, HOME } from "@/ui/tokens";
import { useLogsVisit } from "@/store/logs-visit";

jest.mock("@/lib/auth/client", () => ({
  authClient: { getCookie: jest.fn(async () => ""), signOut: jest.fn(async () => ({})) },
}));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(async () => ({ type: "dismiss" })) }));
jest.mock("@/lib/api/queries/me", () => ({ useMe: jest.fn() }));
jest.mock("@/lib/api/queries/templates", () => ({ useTemplates: jest.fn() }));
jest.mock("@/lib/auth/session", () => ({
  ...jest.requireActual<object>("@/lib/auth/session"),
  useSession: jest.fn(),
}));
const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockCanGoBack = jest.fn(() => true);
const mockSegments = jest.fn(() => ["settings"]);
const mockScreenOptions = jest.fn();
const mockScreen = jest.fn();
type MockScreenProps = { name: string; options?: { headerLeft?: () => ReactNode } };
type MockStackProps = { children: ReactNode; screenOptions?: unknown };
jest.mock("expo-status-bar", () => {
  const { Text: RNText } = jest.requireActual<typeof import("react-native")>("react-native");
  return { StatusBar: ({ style }: { style?: string }) => <RNText>{`status:${style}`}</RNText> };
});
jest.mock("expo-router", () => {
  const { Text: RNText, View: RNView } = jest.requireActual<typeof import("react-native")>("react-native");
  const Stack = ({ children, screenOptions }: MockStackProps) => {
    mockScreenOptions(screenOptions);
    return <RNView testID="settings-stack">{children}</RNView>;
  };
  // Draws each screen's headerLeft so the back button can be pressed.
  Stack.Screen = ({ name, options }: MockScreenProps) => {
    mockScreen(name, options);
    return <RNView testID={`screen-${name}`}>{options?.headerLeft?.()}</RNView>;
  };
  return {
    Redirect: ({ href }: { href: string }) => <RNText>{`redirect:${href}`}</RNText>,
    Stack,
    router: { replace: (...a: unknown[]) => mockReplace(...a) },
    useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack, canGoBack: mockCanGoBack }),
    useSegments: () => mockSegments(),
  };
});

const me = (over: Partial<MeResponse> & { role?: "admin" | "user" } = {}): MeResponse => ({
  signedIn: true,
  admitted: true,
  gate: true,
  user: { id: "u1", name: "Ada", email: "ada@example.com", image: null, role: over.role ?? "user" },
  readOnly: false,
  usage: [],
  ...over,
});

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

function show(m: MeResponse, mine: { slug: string; name: string; status: string; adoptCount: number }[] = []) {
  (useMe as jest.Mock).mockReturnValue({ data: m });
  (useTemplates as jest.Mock).mockReturnValue({ data: { templates: [], mine } });
  // Under the dark inks, as its layout draws it.
  render(
    <QueryClientProvider client={newClient()}>
      <DarkInkProvider>
        <SettingsScreen />
      </DarkInkProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  (WebBrowser.openBrowserAsync as jest.Mock).mockClear();
  mockReplace.mockClear();
  mockPush.mockClear();
  mockBack.mockClear();
  mockCanGoBack.mockReturnValue(true);
  mockSegments.mockReturnValue(["settings"]);
  mockScreenOptions.mockClear();
  mockScreen.mockClear();
  (authClient.signOut as jest.Mock).mockClear();
});

describe("Settings", () => {
  it("shows who is signed in", () => {
    show(me());
    expect(screen.getByText("Ada")).toBeOnTheScreen();
    expect(screen.getByText("ada@example.com")).toBeOnTheScreen();
    expect(screen.getByText("A")).toBeOnTheScreen();
  });

  it("hides Admin from a member, and has Templates but no Chats", () => {
    show(me());
    expect(screen.queryByTestId("settings-admin")).toBeNull();
    expect(screen.getByTestId("settings-templates")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: /Chats/ })).toBeNull();
  });

  it("shows Admin to an admin and opens it on the web", () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    show(me({ role: "admin" }));
    fireEvent.press(screen.getByTestId("settings-admin"));
    expect(open).toHaveBeenCalledWith(ADMIN_URL);
    open.mockRestore();
  });

  it("hides Admin in a read-only session", () => {
    show(me({ role: "admin", readOnly: true }));
    expect(screen.queryByTestId("settings-admin")).toBeNull();
  });

  it("hides Delete Account in a read-only session", () => {
    show(me({ readOnly: true }));
    expect(screen.queryByTestId("settings-delete-account")).toBeNull();
  });

  it("offers Delete Account in a normal session", () => {
    show(me());
    fireEvent.press(screen.getByTestId("settings-delete-account"));
    expect(mockPush).toHaveBeenCalledWith("/settings/delete-account");
  });

  it("draws the Entries bar, and no Build bar though the server still sends that quota", () => {
    const resetsAt = "2026-10-18T16:00:00.000Z";
    show(
      me({
        usage: [
          { quota: "build", label: "Build", used: 3, limit: 200, resetsAt },
          { quota: "ingest", label: "Entries", used: 25, limit: 100, resetsAt },
        ],
      }),
    );
    expect(screen.getByText("25 of 100")).toBeOnTheScreen();
    expect(screen.getByTestId("quota-ingest-fill")).toHaveStyle({ width: "25%" });
    expect(screen.queryByTestId("quota-build")).toBeNull();
    expect(screen.queryByText(/Build/)).toBeNull();
    expect(screen.getByRole("progressbar")).toHaveAccessibilityValue({ min: 0, max: 100, now: 25 });
  });

  it("draws no section when the only quota left is Build", () => {
    show(
      me({ usage: [{ quota: "build", label: "Build", used: 3, limit: 200, resetsAt: "2026-10-18T16:00:00.000Z" }] }),
    );
    expect(screen.queryByText("This Week")).toBeNull();
  });

  it("skips a quota with no limit", () => {
    show(
      me({ usage: [{ quota: "ingest", label: "Entries", used: 0, limit: 0, resetsAt: "2026-10-18T16:00:00.000Z" }] }),
    );
    expect(screen.queryByTestId("quota-ingest")).toBeNull();
  });

  it("says a full quota is used up", () => {
    show(
      me({
        usage: [{ quota: "ingest", label: "Entries", used: 120, limit: 100, resetsAt: "2026-10-18T16:00:00.000Z" }],
      }),
    );
    expect(screen.getByTestId("quota-ingest-fill")).toHaveStyle({ width: "100%" });
    expect(screen.getByText(/^Used up\. It resets Monday/)).toBeOnTheScreen();
  });

  it("lists your templates with their status", () => {
    show(me(), [
      { slug: "a", name: "Gym", status: "draft", adoptCount: 0 },
      { slug: "b", name: "Budget", status: "published", adoptCount: 3 },
    ]);
    expect(screen.getByText("Draft")).toBeOnTheScreen();
    expect(screen.getByText("Published · adopted 3×")).toBeOnTheScreen();
  });

  it("opens a template's own screen, never its web page (which has no session and lands on the sign-in wall)", () => {
    show(me(), [{ slug: "b", name: "Budget", status: "published", adoptCount: 3 }]);
    fireEvent.press(screen.getByTestId("template-b"));
    expect(mockPush).toHaveBeenCalledWith("/templates/b", { withAnchor: true });
    expect(WebBrowser.openBrowserAsync).not.toHaveBeenCalled();
  });

  it("opens Connected AIs from its row", () => {
    show(me());
    fireEvent.press(screen.getByTestId("settings-connected-ais"));
    expect(mockPush).toHaveBeenCalledWith("/settings/connected-ais");
  });

  it("opens the template gallery from its row", () => {
    show(me());
    fireEvent.press(screen.getByTestId("settings-templates"));
    expect(mockPush).toHaveBeenCalledWith("/templates");
  });
});

describe("Settings on the band", () => {
  const usage = (used: number) =>
    me({ usage: [{ quota: "ingest", label: "Entries", used, limit: 100, resetsAt: "2026-10-18T16:00:00.000Z" }] });

  it("draws the page on the band's black and its cards in the band's card grey, with no shadow", () => {
    show(me());
    expect(screen.getByTestId("settings-screen")).toHaveStyle({ backgroundColor: HOME.band });
    expect(screen.getByTestId("settings-screen").props.indicatorStyle).toBe("white");
    expect(screen.getByTestId("profile-card")).toHaveStyle({ backgroundColor: HOME.card, borderColor: HOME.hairline });
    expect(StyleSheet.flatten(screen.getByTestId("profile-card").props.style).boxShadow).toBeUndefined();
    expect(screen.getByTestId("profile-initial")).toHaveStyle({ backgroundColor: HOME.raised });
  });

  it("writes in the dark inks", () => {
    show(me());
    expect(screen.getByText("Ada")).toHaveStyle({ color: DARK_INK.ink });
    expect(screen.getByText("ada@example.com")).toHaveStyle({ color: DARK_INK.ink3 });
    expect(screen.getByText("Delete Account")).toHaveStyle({ color: DARK_INK.bad });
  });

  it("draws a usage bar in white on a track that shows on the card, and red when it is used up", () => {
    show(usage(25));
    expect(screen.getByTestId("quota-ingest-fill")).toHaveStyle({ backgroundColor: DARK_INK.ink });
    expect(screen.getByRole("progressbar")).toHaveStyle({ backgroundColor: DARK_INK.lineStrong });
    screen.unmount();
    show(usage(120));
    expect(screen.getByTestId("quota-ingest-fill")).toHaveStyle({ backgroundColor: DARK_INK.bad });
  });

  it("parts rows with the band's hairline, not the page's", () => {
    show(me());
    const lines = screen.UNSAFE_root.findAll(
      (n) => typeof n.type === "string" && JSON.stringify(n.props.style ?? "").includes(DARK_INK.line),
    );
    expect(lines.length).toBeGreaterThan(0);
    const light = screen.UNSAFE_root.findAll(
      (n) => typeof n.type === "string" && JSON.stringify(n.props.style ?? "").includes(COLORS.line),
    );
    expect(light).toHaveLength(0);
  });
});

describe("Settings gate", () => {
  const withState = (state: SessionState) => {
    (useSession as jest.Mock).mockReturnValue({ state, error: null, me: undefined, refetch: jest.fn() });
    render(<SettingsLayout />);
  };

  it.each<SessionState>(["signedOut", "needsCode", "needsConsent"])(
    "sends a %s session back through the gate",
    (state) => {
      withState(state);
      expect(screen.getByText("redirect:/")).toBeOnTheScreen();
      expect(screen.queryByTestId("settings-stack")).toBeNull();
    },
  );

  it("waits in place while the session is loading, so a cold deep link keeps its route", () => {
    withState("loading");
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
    expect(screen.queryByText("redirect:/")).toBeNull();
    expect(screen.queryByTestId("settings-stack")).toBeNull();
  });

  it.each<SessionState>(["ready", "readOnly"])("shows Settings to a %s session", (state) => {
    withState(state);
    expect(screen.getByTestId("settings-stack")).toBeOnTheScreen();
    expect(screen.queryByText("redirect:/")).toBeNull();
  });

  it("puts its stack on the band under the dark header", () => {
    withState("ready");
    expect(mockScreenOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        ...HEADER_MATERIAL_DARK,
        contentStyle: { backgroundColor: HOME.band },
      }),
    );
  });

  // A standard title (Delete Account) gets an opaque bar in the navigation theme's light card colour unless the bar is
  // transparent: a light band behind its white title. The large title (Settings) is transparent on its own.
  it("keeps every screen's bar transparent over the black, the standard-title Delete Account too", () => {
    withState("ready");
    const stack = mockScreenOptions.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(stack).toMatchObject({ headerTransparent: true, headerShadowVisible: true });
    expect(stack.headerStyle).toBeUndefined();
    const deleteAccount = mockScreen.mock.calls.find(([name]) => name === "delete-account")?.[1] as Record<
      string,
      unknown
    >;
    expect(deleteAccount).toEqual({ title: "Delete Account" });
  });

  it("waits on the band, not a white flash, while the session loads", () => {
    withState("loading");
    const ground = screen.UNSAFE_root.findAll(
      (n) => typeof n.type === "string" && JSON.stringify(n.props.style ?? "").includes(HOME.band),
    );
    expect(ground.length).toBeGreaterThan(0);
    expect(screen.getByText("status:light")).toBeOnTheScreen();
  });

  it("lights the status bar while Settings is in front, and hands it back when a page leaves Settings", () => {
    withState("ready");
    expect(screen.getByText("status:light")).toBeOnTheScreen();
    screen.unmount();
    mockSegments.mockReturnValue(["templates"]);
    withState("ready");
    expect(screen.queryByText("status:light")).toBeNull();
  });

  it("goes back when there is somewhere to go", () => {
    withState("ready");
    fireEvent.press(screen.getByRole("button", { name: "Back" }));
    expect(mockBack).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("goes to Apps when opened cold, so it is never a dead end", () => {
    mockCanGoBack.mockReturnValue(false);
    withState("ready");
    fireEvent.press(screen.getByRole("button", { name: "Back" }));
    expect(mockReplace).toHaveBeenCalledWith("/apps");
    expect(mockBack).not.toHaveBeenCalled();
  });
});

describe("Sign out", () => {
  it("is an action, not a drill-in, and shows progress while it runs", async () => {
    let finish: () => void = () => {};
    (authClient.signOut as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => resolve({}))),
    );
    show(me());
    const row = screen.getByTestId("settings-sign-out");
    expect(screen.queryByTestId("settings-sign-out-busy")).toBeNull();
    fireEvent.press(row);
    await waitFor(() => expect(screen.getByText("Signing Out…")).toBeOnTheScreen());
    expect(screen.getByTestId("settings-sign-out-busy")).toBeOnTheScreen();
    expect(screen.getByTestId("settings-sign-out")).toBeBusy();
    expect(screen.getByTestId("settings-sign-out")).toBeDisabled();
    await act(async () => finish());
    await waitFor(() => expect(screen.queryByText("Signing Out…")).toBeNull());
  });

  it("signs out without asking when nothing is waiting to upload", async () => {
    const alert = jest.spyOn(Alert, "alert");
    show(me());
    fireEvent.press(screen.getByTestId("settings-sign-out"));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/sign-in"));
    expect(alert).not.toHaveBeenCalled();
    expect(authClient.signOut).toHaveBeenCalled();
    alert.mockRestore();
  });

  it("warns when captures are waiting, and keeps the session on Cancel", async () => {
    const wipe = jest.fn();
    const unregister = registerOutbox({ pendingCount: () => 2, wipe });
    const alert = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => {
      buttons?.find((b) => b.style === "cancel")?.onPress?.();
    });
    await expect(signOut(newClient())).resolves.toBe(false);
    expect(alert.mock.calls[0][1]).toMatch(/^2 captures haven't uploaded yet/);
    expect(wipe).not.toHaveBeenCalled();
    expect(authClient.signOut).not.toHaveBeenCalled();
    alert.mockRestore();
    unregister();
  });

  it("still asks when the outbox cannot be counted, rather than wiping unasked", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    const wipe = jest.fn();
    const unregister = registerOutbox({ pendingCount: () => Promise.reject(new Error("sqlite busy")), wipe });
    const alert = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => {
      buttons?.find((b) => b.style === "cancel")?.onPress?.();
    });
    await expect(signOut(newClient())).resolves.toBe(false);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0][1]).toMatch(/^Some captures may not have uploaded yet/);
    expect(wipe).not.toHaveBeenCalled();
    expect(authClient.signOut).not.toHaveBeenCalled();
    alert.mockRestore();
    error.mockRestore();
    unregister();
  });

  it("retries a failed outbox wipe once, then tells the user instead of hiding it", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => {});
    const wipe = jest.fn(async () => {
      throw new Error("disk");
    });
    const unregister = registerOutbox({ pendingCount: () => 0, wipe });
    const alert = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => buttons?.[0]?.onPress?.());
    await act(async () => {
      await expect(signOut(newClient())).resolves.toBe(true);
    });
    expect(wipe).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalled();
    expect(alert.mock.calls[0][0]).toBe("Captures Not Removed");
    expect(authClient.signOut).toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith("/sign-in");
    alert.mockRestore();
    error.mockRestore();
    unregister();
  });

  it("keeps consent until the sign-out request finishes, so the consent screen never shows mid sign-out", async () => {
    let finish: () => void = () => {};
    (authClient.signOut as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => resolve({}))),
    );
    giveConsent("u1");
    kv.set("storelah:logsVisit", "2026-10-01T00:00:00.000Z");
    let done = false;
    const pending = signOut(newClient()).then(() => (done = true));
    await waitFor(() => expect(authClient.signOut).toHaveBeenCalled());
    await act(async () => {});
    expect(done).toBe(false);
    expect(consentGivenAt("u1")).not.toBeNull();
    expect(kv.get("storelah:logsVisit")).not.toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
    await act(async () => {
      finish();
      await pending;
    });
    expect(consentGivenAt("u1")).toBeNull();
    expect(kv.get("storelah:logsVisit")).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith("/sign-in");
    expect(mockReplace).not.toHaveBeenCalledWith("/consent");
  });

  it("wipes the outbox, cache and this user's keys when confirmed", async () => {
    const wipe = jest.fn();
    const unregister = registerOutbox({ pendingCount: async () => 1, wipe });
    const alert = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => {
      buttons?.find((b) => b.style === "destructive")?.onPress?.();
    });
    const client = newClient();
    client.setQueryData(["apps"], { apps: [] });
    giveConsent("u1");
    kv.set("storelah:logsVisit", "2026-10-01T00:00:00.000Z");
    kv.set("storelah:onboarded", true);
    useLogsVisit.setState({ lastVisit: "2026-10-01T00:00:00.000Z" });
    kv.set("storelah:buildModel", "qwen3.8-flash");

    await act(async () => {
      await expect(signOut(client)).resolves.toBe(true);
    });
    expect(wipe).toHaveBeenCalled();
    expect(authClient.signOut).toHaveBeenCalled();
    expect(client.getQueryData(["apps"])).toBeUndefined();
    expect(consentGivenAt("u1")).toBeNull();
    expect(kv.get("storelah:logsVisit")).toBeNull();
    expect(useLogsVisit.getState().lastVisit).toBeNull();
    expect(kv.get("storelah:buildModel")).toBeNull();
    expect(kv.get("storelah:onboarded")).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith("/sign-in");
    alert.mockRestore();
    unregister();
  });
});
