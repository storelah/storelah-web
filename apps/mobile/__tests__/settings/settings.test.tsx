import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Alert, StyleSheet } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { SafeAreaProvider } from "react-native-safe-area-context";

import SettingsLayout from "../../app/settings/_layout";
import SettingsScreen from "../../app/settings/index";
import type { MeResponse } from "@storelah/shared/api/contracts";

import { HEADER_MATERIAL } from "@/features/shell/headers";
import { useMe } from "@/lib/api/queries/me";
import { authClient } from "@/lib/auth/client";
import { useSession, type SessionState } from "@/lib/auth/session";
import { registerOutbox, signOut } from "@/lib/auth/sign-out";
import { agreeBeforeSignIn, consentGivenAt, giveConsent, pendingConsentAt } from "@/lib/consent";
import { kv } from "@/lib/kv";
import { setAppearance } from "@/ui/appearance";
import { Icon } from "@/ui/Icon";
import { COLORS, DARK_INK, PAGE_DARK_INK, THEME, ThemeInkProvider, readableText } from "@/ui/tokens";
import { useLogsVisit } from "@/store/logs-visit";
import { useUpNextHidden } from "@/store/up-next";

jest.mock("@/lib/auth/client", () => ({
  authClient: { getCookie: jest.fn(async () => ""), signOut: jest.fn(async () => ({})) },
}));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(async () => ({ type: "dismiss" })) }));
jest.mock("@/lib/api/queries/me", () => ({ useMe: jest.fn() }));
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

/** A week's reset still to come, so the phone counts what me says (features/capture/quota.ts usedNow). */
const RESETS = new Date(Date.now() + 3 * 86_400_000).toISOString();
const METRICS = { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 59, left: 0, right: 0, bottom: 34 } };

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

function show(m: MeResponse) {
  (useMe as jest.Mock).mockReturnValue({ data: m });
  // Under the root's inks (ThemeRoot's ThemeInkProvider), as the app draws it.
  render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <QueryClientProvider client={newClient()}>
        <ThemeInkProvider>
          <SettingsScreen />
        </ThemeInkProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

afterEach(() => act(() => setAppearance("system")));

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

  it("scrolls under the status bar, not behind it, so its title never runs over the clock (round 93)", () => {
    show(me());
    // As Notifications: the page starts at the status bar's foot and the bar's strip is the page's own ground.
    const page = screen.getByTestId("settings-screen");
    expect(page.props.contentInsetAdjustmentBehavior).toBe("never");
    expect(StyleSheet.flatten(page.props.style)).toMatchObject({ marginTop: METRICS.insets.top });
    // Its head 4 under the bar, PageHead's own 4 (board v127 `.tpl-hd`): none of Screen's 16 on top.
    expect(StyleSheet.flatten(page.props.contentContainerStyle).paddingTop).toBe(0);
    // The home indicator's room, which the automatic inset gave before, is the content's own.
    expect(StyleSheet.flatten(page.props.contentContainerStyle).paddingBottom).toBeGreaterThanOrEqual(
      METRICS.insets.bottom,
    );
    expect(page.props.scrollIndicatorInsets).toMatchObject({ bottom: METRICS.insets.bottom });
  });

  it("has Templates but no Chats", () => {
    show(me());
    expect(screen.getByTestId("settings-templates")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: /Chats/ })).toBeNull();
  });

  // Round 75: the website and the app are kept apart, so Admin stays on the web, for everyone.
  it.each([
    ["a member", me()],
    ["an admin", me({ role: "admin" })],
    ["an admin in a read-only session", me({ role: "admin", readOnly: true })],
  ])("shows %s no Admin row and no Voice row", (_who, m) => {
    show(m);
    expect(screen.queryByTestId("settings-admin")).toBeNull();
    expect(screen.queryByText("Admin")).toBeNull();
    expect(screen.queryByTestId("settings-voice")).toBeNull();
    expect(screen.queryByText("Voice")).toBeNull();
  });

  it("opens Licences from its row", () => {
    show(me());
    fireEvent.press(screen.getByTestId("settings-licences"));
    expect(mockPush).toHaveBeenCalledWith("/settings/licences");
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
    const resetsAt = RESETS;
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
    show(me({ usage: [{ quota: "build", label: "Build", used: 3, limit: 200, resetsAt: RESETS }] }));
    expect(screen.queryByText("This Week")).toBeNull();
  });

  it("skips a quota with no limit", () => {
    show(me({ usage: [{ quota: "ingest", label: "Entries", used: 0, limit: 0, resetsAt: RESETS }] }));
    expect(screen.queryByTestId("quota-ingest")).toBeNull();
  });

  it("says a full quota is used up", () => {
    show(
      me({
        usage: [{ quota: "ingest", label: "Entries", used: 120, limit: 100, resetsAt: RESETS }],
      }),
    );
    expect(screen.getByTestId("quota-ingest-fill")).toHaveStyle({ width: "100%" });
    expect(screen.getByText(/^Used up\. It resets Monday/)).toBeOnTheScreen();
  });

  it("counts nothing used once the week has reset, until me is read again (round 88)", () => {
    show(
      me({
        usage: [{ quota: "ingest", label: "Entries", used: 200, limit: 200, resetsAt: "2026-10-18T16:00:00.000Z" }],
      }),
    );
    expect(screen.getByText("0 of 200")).toBeOnTheScreen();
    expect(screen.getByTestId("quota-ingest-fill")).toHaveStyle({ width: "0%" });
  });

  it("opens Connected AIs from its row, which says what it's for in the board's words (round 97)", () => {
    show(me());
    expect(screen.getByText("Ask Claude or ChatGPT about what you keep here")).toBeOnTheScreen();
    fireEvent.press(screen.getByTestId("settings-connected-ais"));
    expect(mockPush).toHaveBeenCalledWith("/settings/connected-ais");
  });

  it("opens the template gallery from its row", () => {
    show(me());
    fireEvent.press(screen.getByTestId("settings-templates"));
    expect(mockPush).toHaveBeenCalledWith("/templates");
  });
});

// Founder, 30 Nov: "turn the settings page into light mode for now with white bg", as the rest of the app. Board v127
// (`SCREENS.acct`, `.acp`): its cards are the grey grouped ones, with no edge and no shadow.
describe("Settings on the page's white", () => {
  it("draws the page on the white and its cards grey, with no edge or shadow", () => {
    show(me());
    expect(screen.getByTestId("settings-screen")).toHaveStyle({ backgroundColor: COLORS.bg });
    const card = StyleSheet.flatten(screen.getByTestId("profile-card").props.style);
    expect(card).toMatchObject({ backgroundColor: COLORS.surface, borderWidth: 0, borderRadius: 20, padding: 16 });
    expect(card.boxShadow).toBeUndefined();
    // `.ac-av`: the letter on `--surface-2`, 600 22/28.
    expect(screen.getByTestId("profile-initial")).toHaveStyle({ backgroundColor: COLORS.surface2 });
    expect(screen.getByText("A")).toHaveStyle({ fontFamily: "Geist-SemiBold", fontSize: 22, lineHeight: 28 });
  });

  it("draws no icon on any row, and Delete Account as plain red words with no chevron", () => {
    show(me());
    // The page head's Back and the chevrons of the rows that open a page; nothing leads a row.
    expect(new Set(screen.UNSAFE_getAllByType(Icon).map((i) => i.props.name))).toEqual(
      new Set(["back", "chevronRight"]),
    );
    expect(within(screen.getByTestId("settings-delete-account")).UNSAFE_queryAllByType(Icon)).toHaveLength(0);
    expect(within(screen.getByTestId("settings-sign-out")).UNSAFE_queryAllByType(Icon)).toHaveLength(0);
    // The red words (`--c-over-ink`): the app's red, deepened to read as text.
    expect(screen.getByText("Delete Account")).toHaveStyle({ color: readableText(COLORS.bad) });
    // `.acp .ac-row`: at least 52 high.
    expect(StyleSheet.flatten(screen.getByTestId("settings-licences").props.style)).toMatchObject({ minHeight: 52 });
  });

  it("titles its sections in 600 20/26 (`.ac-h`)", () => {
    show(me({ usage: [{ quota: "ingest", label: "Entries", used: 48, limit: 200, resetsAt: RESETS }] }));
    expect(screen.getByText("This Week")).toHaveStyle({
      fontFamily: "Geist-SemiBold",
      fontSize: 20,
      lineHeight: 26,
      letterSpacing: -0.2,
    });
    expect(screen.getByText("Entries, recorded or typed, and voice sessions")).toHaveStyle({
      fontSize: 13,
      lineHeight: 18,
    });
  });

  it("writes in the page's inks", () => {
    show(me());
    expect(screen.getByText("Ada")).toHaveStyle({ color: COLORS.ink });
    expect(screen.getByText("ada@example.com")).not.toHaveStyle({ color: DARK_INK.ink3 });
    expect(screen.getByText("Delete Account")).not.toHaveStyle({ color: DARK_INK.bad });
  });
});

// Founder, 1 Dec: Appearance in Settings, System (the default), Light or Dark.
describe("Appearance", () => {
  it("says System until a choice is made, and lists the three choices with a tick on the chosen one", () => {
    show(me());
    expect(screen.getByTestId("settings-appearance-value")).toHaveTextContent("System");
    fireEvent.press(screen.getByTestId("settings-appearance"));
    const checked = (v: string) =>
      screen.getByTestId(`settings-appearance-menu-${v}`).props.accessibilityState?.checked;
    expect(["system", "light", "dark"].map(checked)).toEqual([true, false, false]);
  });

  it("keeps the choice on the phone and redraws Settings on the dark page", () => {
    show(me());
    fireEvent.press(screen.getByTestId("settings-appearance"));
    fireEvent.press(screen.getByTestId("settings-appearance-menu-dark"));
    expect(kv.get("storelah:appearance")).toBe("dark");
    expect(screen.getByTestId("settings-appearance-value")).toHaveTextContent("Dark");
    expect(screen.queryByTestId("settings-appearance-menu")).toBeNull();
    expect(screen.getByTestId("settings-screen")).toHaveStyle({ backgroundColor: PAGE_DARK_INK.bg });
    expect(screen.getByTestId("profile-card")).toHaveStyle({ backgroundColor: PAGE_DARK_INK.surface });
    expect(screen.getByText("Ada")).toHaveStyle({ color: PAGE_DARK_INK.ink });
    expect(screen.getByText("ada@example.com")).toHaveStyle({ color: THEME.dark.secondaryText });
  });

  it("is per device: signing out keeps it", async () => {
    kv.set("storelah:appearance", "dark");
    await act(async () => {
      await signOut(newClient());
    });
    expect(kv.get("storelah:appearance")).toBe("dark");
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

  it("puts its stack on the page's white under the header material", () => {
    withState("ready");
    expect(mockScreenOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        ...HEADER_MATERIAL,
        contentStyle: { backgroundColor: COLORS.bg },
      }),
    );
  });

  it("puts its stack on the dark page in dark", () => {
    act(() => setAppearance("dark"));
    withState("ready");
    expect(mockScreenOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ contentStyle: { backgroundColor: PAGE_DARK_INK.bg } }),
    );
  });

  it("draws no dark bar: no dark material, the standard-title Delete Account included", () => {
    withState("ready");
    const stack = mockScreenOptions.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(stack.headerTransparent).toBeUndefined();
    expect(stack.unstable_nativeProps).toBeUndefined();
    const deleteAccount = mockScreen.mock.calls.find(([name]) => name === "delete-account")?.[1] as Record<
      string,
      unknown
    >;
    expect(deleteAccount).toEqual({ title: "Delete Account" });
    expect(mockScreen).toHaveBeenCalledWith("licences", { title: "Licences" });
  });

  it("waits with the root's dark status bar text while the session loads", () => {
    withState("loading");
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
    expect(screen.queryByText("status:light")).toBeNull();
  });

  it("leaves the status bar to the root's dark text", () => {
    withState("ready");
    expect(screen.queryByText("status:light")).toBeNull();
  });

  it("draws no native header on its first screen: its title is in the page (round 93)", () => {
    withState("ready");
    expect(mockScreen).toHaveBeenCalledWith("index", expect.objectContaining({ headerShown: false }));
  });

  it("draws no native header on Connected AIs either: it has the page's own head (board v127)", () => {
    withState("ready");
    expect(mockScreen).toHaveBeenCalledWith("connected-ais", expect.objectContaining({ headerShown: false }));
  });
});

// Board v120 round 93: Settings' head in the page, as Templates' (`.topbar.tpl-hd`): the round Back and the title in an
// app page's 700 28/34, scrolling with the page; no native large title collapsing to a centred one.
describe("Settings' head", () => {
  it("is the round back button and Settings in 700 28/34", () => {
    show(me());
    expect(screen.getByRole("header", { name: "Settings" })).toHaveStyle({
      fontFamily: "Geist-Bold",
      fontSize: 28,
      lineHeight: 34,
      letterSpacing: -0.56,
    });
    expect(StyleSheet.flatten(screen.getByTestId("settings-head-back").props.style)).toMatchObject({
      width: 44,
      height: 44,
      borderRadius: 22,
    });
  });

  it("goes back when there is somewhere to go", () => {
    show(me());
    fireEvent.press(screen.getByRole("button", { name: "Back" }));
    expect(mockBack).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("goes to Apps when opened cold, so it is never a dead end", () => {
    mockCanGoBack.mockReturnValue(false);
    show(me());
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

  it("keeps consent until the sign-out request finishes, so Sign in never asks for it mid sign-out", async () => {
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
    agreeBeforeSignIn();
    kv.set("storelah:logsVisit", "2026-10-01T00:00:00.000Z");
    kv.set("storelah:onboarded", true);
    useLogsVisit.setState({ lastVisit: "2026-10-01T00:00:00.000Z" });
    kv.set("storelah:buildModel", "qwen3.8-flash");
    useUpNextHidden.getState().clearToday("todo:call");

    await act(async () => {
      await expect(signOut(client)).resolves.toBe(true);
    });
    expect(wipe).toHaveBeenCalled();
    expect(authClient.signOut).toHaveBeenCalled();
    expect(client.getQueryData(["apps"])).toBeUndefined();
    expect(consentGivenAt("u1")).toBeNull();
    expect(pendingConsentAt()).toBeNull();
    expect(kv.get("storelah:logsVisit")).toBeNull();
    expect(useLogsVisit.getState().lastVisit).toBeNull();
    expect(kv.get("storelah:buildModel")).toBeNull();
    expect(kv.get("storelah:onboarded")).toBeNull();
    expect(kv.get("storelah:upNextHidden")).toBeNull();
    expect(useUpNextHidden.getState().hidden).toEqual({});
    expect(mockReplace).toHaveBeenCalledWith("/sign-in");
    alert.mockRestore();
    unregister();
  });
});
