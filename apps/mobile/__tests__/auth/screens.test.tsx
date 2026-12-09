import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as WebBrowser from "expo-web-browser";
import type { ReactElement } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import Invite from "../../app/(auth)/invite";
import SignIn from "../../app/(auth)/sign-in";
import type { MeResponse } from "@storelah/shared/api/contracts";

import { GOOGLE_BUTTON } from "@/features/sign-in/GoogleButton";
import { qk } from "@/lib/api/queries/keys";
import { authClient } from "@/lib/auth/client";
import { SessionProvider } from "@/lib/auth/session";
import { consentGivenAt, pendingConsentAt, withdrawConsent } from "@/lib/consent";
import { setAppearance } from "@/ui/appearance";
import { COLORS, PAGE_DARK_INK, THEME, ThemeInkProvider } from "@/ui/tokens";

// A cookie jar like the SecureStore one: signOut empties it, a Google sign-in fills it.
let mockCookie = "storelah.session=abc";
jest.mock("@/lib/auth/client", () => ({
  authClient: {
    getCookie: jest.fn(async () => mockCookie),
    signIn: {
      social: jest.fn(async () => {
        mockCookie = "storelah.session=next";
        return { data: { redirect: true }, error: null };
      }),
    },
    signOut: jest.fn(async () => {
      mockCookie = "";
      return {};
    }),
  },
}));
jest.mock("expo-web-browser", () => ({ openBrowserAsync: jest.fn(async () => ({ type: "opened" })) }));
const mockReplace = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ replace: mockReplace }) }));

// GET /api/me answers `meReply`; every other request takes the next `respond` in line.
const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const queued: Response[] = [];
let meReply: () => Response;
fetchMock.mockImplementation(async (url: string) =>
  url.endsWith("/api/me") ? meReply() : (queued.shift() ?? json(500, { error: "unexpected" })),
);
const respond = (status: number, body: unknown) => queued.push(json(status, body));
const postCalls = () => (fetchMock.mock.calls as [string, RequestInit][]).filter(([url]) => !url.endsWith("/api/me"));

const me = (id: string, admitted = true): MeResponse => ({
  signedIn: true,
  admitted,
  gate: true,
  user: { id, name: id, email: `${id}@example.com`, image: null, role: "user" },
  readOnly: false,
  usage: [],
});

function renderWithQuery(ui: ReactElement, client = newClient()) {
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}
// gcTime Infinity: no 5-minute collection timer outlives a test and keeps jest from exiting.
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
const METRICS = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, bottom: 34, left: 0, right: 0 } };
const withSession = (ui: ReactElement, client: QueryClient) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <QueryClientProvider client={client}>
      <SessionProvider>
        <ThemeInkProvider>{ui}</ThemeInkProvider>
      </SessionProvider>
    </QueryClientProvider>
  </SafeAreaProvider>
);
const social = authClient.signIn.social as jest.Mock;
const signedOut = () => json(401, { error: "Sign in" });
const consentPosts = () => postCalls().filter(([url]) => /\/api\/me\/consent$/.test(url));

beforeEach(() => {
  social.mockClear();
  fetchMock.mockClear();
  queued.length = 0;
  mockReplace.mockClear();
  mockCookie = "storelah.session=abc";
  meReply = () => json(200, me("userA"));
  withdrawConsent();
});

describe("Sign-in", () => {
  afterEach(() => act(() => setAppearance("system")));

  it("draws the board's welcome: the mesh, the picture, the words, Google's button and the footnote", async () => {
    meReply = signedOut;
    const client = newClient();
    render(withSession(<SignIn />, client));
    await waitFor(() => expect(client.getQueryState(qk.me)?.status).toBe("error"));
    expect(screen.getByLabelText("storelah")).toBeOnTheScreen();
    expect(screen.getByLabelText(/^A reminder: Call the dentist, today at 4 pm\./)).toBeOnTheScreen();
    expect(screen.getByTestId("week-still")).toBeOnTheScreen();
    expect(screen.getByText("Say it. It’s saved.")).toBeOnTheScreen();
    expect(screen.getByText("Then ask any AI about it.")).toBeOnTheScreen();
    expect(screen.getByTestId("sign-in-footnote")).toHaveTextContent("By continuing, you agree to the Privacy Policy.");
    // Google only: no Apple button.
    expect(screen.queryByText(/Apple/)).toBeNull();
    expect(screen.queryByTestId("apple-sign-in")).toBeNull();
  });

  it.each(["light", "dark"] as const)(
    "draws Google's own button, white with its grey edge, in the %s theme",
    (scheme) => {
      meReply = signedOut;
      act(() => setAppearance(scheme));
      render(withSession(<SignIn />, newClient()));
      expect(screen.getByTestId("google-sign-in")).toHaveStyle({
        height: 52,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: GOOGLE_BUTTON.edge,
        backgroundColor: GOOGLE_BUTTON.fill,
      });
      expect(screen.getByTestId("sign-in-screen")).toHaveStyle({ backgroundColor: THEME[scheme].ink.bg });
    },
  );

  it("agrees before the browser opens, and the account that signs in takes the agreement", async () => {
    meReply = signedOut;
    const client = newClient();
    render(withSession(<SignIn />, client));
    await waitFor(() => expect(client.getQueryState(qk.me)?.status).toBe("error"));
    let pendingWhenOpened: string | null = null;
    social.mockImplementationOnce(async () => {
      pendingWhenOpened = pendingConsentAt();
      meReply = () => json(200, me("userA"));
      return { data: { redirect: true }, error: null };
    });
    respond(200, { ok: true });
    fireEvent.press(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
    expect(social).toHaveBeenCalledWith({ provider: "google", callbackURL: "/" });
    expect(pendingWhenOpened).not.toBeNull();
    await waitFor(() => expect(consentGivenAt("userA")).toBe(pendingWhenOpened));
    expect(pendingConsentAt()).toBeNull();
    // Recorded on the account once, so another device does not ask again.
    await waitFor(() => expect(consentPosts()).toHaveLength(1));
    expect(consentPosts()[0][1].method).toBe("POST");
  });

  it("forgets the agreement when the browser is closed without signing in", async () => {
    meReply = signedOut;
    const client = newClient();
    render(withSession(<SignIn />, client));
    await waitFor(() => expect(client.getQueryState(qk.me)?.status).toBe("error"));
    social.mockImplementationOnce(async () => ({ data: null, error: null }));
    fireEvent.press(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(social).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled());
    expect(pendingConsentAt()).toBeNull();
    expect(screen.queryByText("Couldn't sign in")).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("shows the error and forgets the agreement when Google sign-in fails", async () => {
    meReply = signedOut;
    render(withSession(<SignIn />, newClient()));
    social.mockImplementationOnce(async () => ({ data: null, error: { message: "Google said no" } }));
    fireEvent.press(screen.getByRole("button", { name: "Continue with Google" }));
    expect(await screen.findByText("Google said no")).toBeOnTheScreen();
    expect(screen.getByText("Couldn't sign in")).toBeOnTheScreen();
    expect(pendingConsentAt()).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("gives an account not yet admitted the agreement at once, and sends it once the account is admitted", async () => {
    meReply = signedOut;
    const client = newClient();
    render(withSession(<SignIn />, client));
    await waitFor(() => expect(client.getQueryState(qk.me)?.status).toBe("error"));
    social.mockImplementationOnce(async () => {
      meReply = () => json(200, me("userA", false));
      return { data: { redirect: true }, error: null };
    });
    fireEvent.press(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(consentGivenAt("userA")).not.toBeNull());
    expect(pendingConsentAt()).toBeNull();
    expect(consentPosts()).toHaveLength(0);

    meReply = () => json(200, me("userA"));
    respond(200, { ok: true });
    await act(async () => {
      await client.invalidateQueries({ queryKey: qk.me });
    });
    await waitFor(() => expect(consentPosts()).toHaveLength(1));
  });

  it("signed in without consent anywhere: Continue agrees for the account and goes on, with no trip to Google", async () => {
    const client = newClient();
    render(withSession(<SignIn />, client));
    await waitFor(() => expect(client.getQueryState(qk.me)?.status).toBe("success"));
    respond(200, { ok: true });
    fireEvent.press(screen.getByRole("button", { name: "Continue with Google" }));
    expect(consentGivenAt("userA")).not.toBeNull();
    expect(mockReplace).toHaveBeenCalledWith("/");
    expect(social).not.toHaveBeenCalled();
    await waitFor(() => expect(consentPosts()).toHaveLength(1));
  });

  it("links the privacy policy from the footnote", () => {
    meReply = signedOut;
    render(withSession(<SignIn />, newClient()));
    fireEvent.press(screen.getByRole("link", { name: "Privacy Policy" }));
    expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(expect.stringMatching(/\/privacy$/));
  });
});

describe("Invite", () => {
  // The dark-mode sweep's simple worked example: the same screen, read in both schemes.
  it.each(["light", "dark"] as const)("draws its fields and keyboard in the %s scheme", (scheme) => {
    act(() => setAppearance(scheme));
    renderWithQuery(
      <ThemeInkProvider>
        <Invite />
      </ThemeInkProvider>,
    );
    const t = THEME[scheme];
    const code = screen.getByTestId("invite-code");
    expect(code).toHaveStyle({ borderColor: t.ink.lineStrong, color: t.ink.ink });
    expect(code.props.placeholderTextColor).toBe(t.placeholder);
    expect(code.props.keyboardAppearance).toBe(scheme);
    expect(screen.getByTestId("invite-divider")).toHaveStyle({ backgroundColor: t.ink.line });
    expect(t.ink.bg).toBe(scheme === "dark" ? PAGE_DARK_INK.bg : COLORS.bg);
    act(() => setAppearance("system"));
  });

  it("reads Invite Code and posts the code, then goes home", async () => {
    renderWithQuery(<Invite />);
    expect(screen.getByRole("header", { name: "Invite Code" })).toBeOnTheScreen();
    respond(200, { ok: true, next: "/build" });
    fireEvent.changeText(screen.getByTestId("invite-code"), " SECRET ");
    fireEvent.press(screen.getByTestId("invite-submit"));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
    const [url, init] = postCalls()[0];
    expect(url).toMatch(/\/api\/prerelease\/pass$/);
    expect(init.body).toBe(JSON.stringify({ code: "SECRET" }));
  });

  it.each([
    [400, "That code isn't right."],
    [429, "Too many tries. Wait a few minutes."],
  ])("shows the %i message verbatim", async (status, message) => {
    renderWithQuery(<Invite />);
    respond(status, { error: message });
    fireEvent.changeText(screen.getByTestId("invite-code"), "nope");
    fireEvent.press(screen.getByTestId("invite-submit"));
    expect(await screen.findByText(message)).toBeOnTheScreen();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("joins the waitlist from the app and says when the address was already on it", async () => {
    renderWithQuery(<Invite />);
    respond(200, { ok: true, alreadyJoined: true });
    fireEvent.changeText(screen.getByTestId("waitlist-email"), "ana@example.com");
    fireEvent.press(screen.getByRole("button", { name: "Join the Waitlist" }));
    expect(await screen.findByText("You're already on the list. We'll email you at launch.")).toBeOnTheScreen();
    const [, init] = postCalls()[0];
    expect(init.body).toBe(JSON.stringify({ email: "ana@example.com", source: "app" }));
  });

  it("Use Another Account wipes the session, and the next Google sign-in lands home as the new user", async () => {
    const client = newClient();
    meReply = () => json(200, me("userA", false));
    const view = render(withSession(<Invite />, client));
    await waitFor(() => expect(client.getQueryState(qk.me)?.status).toBe("success"));

    meReply = () => json(401, { error: "Sign in" });
    fireEvent.press(screen.getByRole("button", { name: "Use Another Account" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/sign-in"));
    expect(authClient.signOut).toHaveBeenCalled();
    expect(client.getQueryState(qk.me)?.status).toBe("error");

    meReply = () => json(200, me("userB"));
    view.rerender(withSession(<SignIn />, client));
    fireEvent.press(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
    expect(client.getQueryData<MeResponse>(qk.me)?.user.id).toBe("userB");
  });
});
