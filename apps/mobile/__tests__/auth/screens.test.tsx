import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as WebBrowser from "expo-web-browser";
import type { ReactElement } from "react";

import Consent from "../../app/(auth)/consent";
import Invite from "../../app/(auth)/invite";
import SignIn from "../../app/(auth)/sign-in";
import type { MeResponse } from "@storelah/shared/api/contracts";

import { qk } from "@/lib/api/queries/keys";
import { authClient } from "@/lib/auth/client";
import { SessionProvider } from "@/lib/auth/session";
import { consentGivenAt, withdrawConsent } from "@/lib/consent";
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
const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const withSession = (ui: ReactElement, client: QueryClient) => (
  <QueryClientProvider client={client}>
    <SessionProvider>{ui}</SessionProvider>
  </QueryClientProvider>
);

beforeEach(() => {
  fetchMock.mockClear();
  queued.length = 0;
  mockReplace.mockClear();
  mockCookie = "storelah.session=abc";
  meReply = () => json(200, me("userA"));
  withdrawConsent();
});

describe("Sign-in", () => {
  it("starts Google sign-in back to the app root", async () => {
    renderWithQuery(<SignIn />);
    fireEvent.press(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() =>
      expect(authClient.signIn.social).toHaveBeenCalledWith({ provider: "google", callbackURL: "/" }),
    );
  });

  it("links the privacy policy", () => {
    renderWithQuery(<SignIn />);
    fireEvent.press(screen.getByRole("button", { name: "Privacy Policy" }));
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

describe("Consent", () => {
  it("names every AI processor by its kind and job, no vendor, and stores consent for the signed-in user on agree", async () => {
    render(withSession(<Consent />, newClient()));
    expect(screen.getByText(/sends what you record and type to these outside AI services/)).toBeOnTheScreen();
    expect(screen.queryByText(/Grok|OpenRouter|Qwen|DashScope|Alibaba|Jev|TypeSafe|builds your apps/)).toBeNull();
    for (const name of ["An AI speech-to-text service", "An AI language service", "An AI routing service"]) {
      expect(screen.getByText(name)).toBeOnTheScreen();
    }
    const agree = screen.getByTestId("consent-agree");
    await waitFor(() => expect(agree).toBeEnabled());
    expect(consentGivenAt("userA")).toBeNull();
    expect(postCalls()).toHaveLength(0);
    respond(200, { ok: true });
    fireEvent.press(agree);
    expect(consentGivenAt("userA")).not.toBeNull();
    expect(consentGivenAt("userB")).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith("/");
    // Also recorded on the account, so another device does not ask again; then me is fetched again.
    await waitFor(() =>
      expect(postCalls().map(([url]) => url)).toEqual([expect.stringMatching(/\/api\/me\/consent$/)]),
    );
    expect(postCalls()[0][1].method).toBe("POST");
  });

  it("does not send consent the account already has", async () => {
    meReply = () => json(200, { ...me("userA"), aiConsentAt: "2026-10-16T01:00:00.000Z" });
    render(withSession(<Consent />, newClient()));
    const agree = screen.getByTestId("consent-agree");
    await waitFor(() => expect(agree).toBeEnabled());
    fireEvent.press(agree);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
    expect(postCalls()).toHaveLength(0);
  });

  it("lets the user leave without agreeing", async () => {
    render(withSession(<Consent />, newClient()));
    meReply = () => json(401, { error: "Sign in" });
    fireEvent.press(screen.getByRole("button", { name: "Use Another Account" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/sign-in"));
    expect(authClient.signOut).toHaveBeenCalled();
    expect(consentGivenAt("userA")).toBeNull();
  });
});
