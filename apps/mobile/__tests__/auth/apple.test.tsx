import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import { Platform, StyleSheet, View } from "react-native";

import SignIn from "../../app/(auth)/sign-in";
import type { MeResponse } from "@storelah/shared/api/contracts";

import { qk } from "@/lib/api/queries/keys";
import { SessionProvider } from "@/lib/auth/session";
import { appleSignInEnabled, signInWithApple } from "@/lib/auth/apple";
import { authClient } from "@/lib/auth/client";
import { setAppearance } from "@/ui/appearance";
import { THEME, ThemeInkProvider } from "@/ui/tokens";

// Node's crypto, typed here because the app's tsconfig has no Node types.
type NodeCrypto = {
  createHash(alg: string): { update(data: string): { digest(enc: "hex"): string } };
  randomBytes(n: number): Uint8Array;
};
const { createHash } = jest.requireActual<NodeCrypto>("crypto");

jest.mock("@/lib/auth/client", () => ({
  authClient: {
    getCookie: jest.fn(async () => ""),
    signIn: { social: jest.fn(async () => ({ data: { token: "t" }, error: null })) },
    signOut: jest.fn(async () => ({})),
  },
}));
jest.mock("expo-crypto", () => {
  const nodeCrypto = jest.requireActual<NodeCrypto>("crypto");
  return {
    CryptoDigestAlgorithm: { SHA256: "SHA-256" },
    getRandomBytes: (n: number) => new Uint8Array(nodeCrypto.randomBytes(n)),
    digestStringAsync: async (_alg: string, data: string) => nodeCrypto.createHash("sha256").update(data).digest("hex"),
  };
});
const mockReplace = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ replace: mockReplace }) }));

const me: MeResponse = {
  signedIn: true,
  admitted: true,
  gate: true,
  user: { id: "u1", name: "u1", email: "u1@example.com", image: null, role: "user" },
  readOnly: false,
  usage: [],
};
// GET /api/me answers 401 until a sign-in succeeds, then the signed-in user.
let signedIn = false;
const fetchMock = jest.fn(async () =>
  signedIn
    ? new Response(JSON.stringify(me), { status: 200 })
    : new Response(JSON.stringify({ error: "Sign in" }), { status: 401 }),
);
globalThis.fetch = fetchMock as unknown as typeof fetch;

const social = authClient.signIn.social as jest.Mock;
const signInAsync = AppleAuthentication.signInAsync as jest.Mock;
const isAvailableAsync = AppleAuthentication.isAvailableAsync as jest.Mock;
const ORIGINAL_FLAG = process.env.EXPO_PUBLIC_APPLE_SIGNIN;

let client: QueryClient;
// Waits for GET /api/me to settle so no query update lands after the test ends.
const meSettled = () => waitFor(() => expect(client.getQueryState(qk.me)?.status).not.toBe("pending"));

function renderSignIn() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(
    <QueryClientProvider client={client}>
      <SessionProvider>
        <ThemeInkProvider>
          <SignIn />
        </ThemeInkProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  signedIn = false;
  social.mockClear();
  social.mockImplementation(async () => {
    signedIn = true;
    return { data: { token: "t" }, error: null };
  });
  mockReplace.mockClear();
  process.env.EXPO_PUBLIC_APPLE_SIGNIN = "1";
});
afterEach(() => {
  process.env.EXPO_PUBLIC_APPLE_SIGNIN = ORIGINAL_FLAG;
  jest.restoreAllMocks();
});

describe("appleSignInEnabled", () => {
  it("is on for iOS with the flag set", () => {
    expect(appleSignInEnabled()).toBe(true);
    process.env.EXPO_PUBLIC_APPLE_SIGNIN = "true";
    expect(appleSignInEnabled()).toBe(true);
  });

  it.each([undefined, "", "0", "false"])("is off when the flag is %p", (flag) => {
    process.env.EXPO_PUBLIC_APPLE_SIGNIN = flag;
    expect(appleSignInEnabled()).toBe(false);
  });

  it("is off on Android even with the flag set", () => {
    jest.replaceProperty(Platform, "OS", "android");
    expect(appleSignInEnabled()).toBe(false);
  });
});

describe("signInWithApple", () => {
  it("sends the identity token with the raw nonce, after giving Apple its SHA-256", async () => {
    await expect(signInWithApple()).resolves.toEqual({ status: "signed-in" });
    const [{ nonce: hashed, requestedScopes }] = signInAsync.mock.calls[0] as [
      { nonce: string; requestedScopes: number[] },
    ];
    expect(requestedScopes).toEqual([
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
    ]);
    expect(social).toHaveBeenCalledWith({
      provider: "apple",
      idToken: { token: "mock-identity-token", nonce: expect.stringMatching(/^[0-9a-f]{64}$/) },
    });
    const [{ idToken }] = social.mock.calls[0] as [{ idToken: { nonce: string } }];
    expect(createHash("sha256").update(idToken.nonce).digest("hex")).toBe(hashed);
  });

  it("uses a fresh nonce every time", async () => {
    await signInWithApple();
    await signInWithApple();
    const nonces = (social.mock.calls as [{ idToken: { nonce: string } }][]).map(([b]) => b.idToken.nonce);
    expect(new Set(nonces).size).toBe(2);
  });

  it("passes on the name and email Apple shares on the first sign-in", async () => {
    signInAsync.mockResolvedValueOnce({
      user: "u",
      state: null,
      fullName: {
        givenName: "Ada",
        familyName: "Lovelace",
        middleName: null,
        namePrefix: null,
        nameSuffix: null,
        nickname: null,
      },
      email: "abc@privaterelay.appleid.com",
      realUserStatus: 1,
      identityToken: "tok",
      authorizationCode: "code",
    });
    await signInWithApple();
    expect(social).toHaveBeenCalledWith({
      provider: "apple",
      idToken: {
        token: "tok",
        nonce: expect.any(String),
        user: { name: { firstName: "Ada", lastName: "Lovelace" }, email: "abc@privaterelay.appleid.com" },
      },
    });
  });

  it("reports a closed sheet as cancelled without calling the server", async () => {
    signInAsync.mockRejectedValueOnce(Object.assign(new Error("canceled"), { code: "ERR_REQUEST_CANCELED" }));
    await expect(signInWithApple()).resolves.toEqual({ status: "cancelled" });
    expect(social).not.toHaveBeenCalled();
  });

  it("throws a readable error when Apple returns no token or the server refuses", async () => {
    signInAsync.mockResolvedValueOnce({ user: "u", identityToken: null, fullName: null, email: null });
    await expect(signInWithApple()).rejects.toThrow("Apple sign-in didn't finish. Try again.");
    social.mockResolvedValueOnce({ data: null, error: { message: "Invalid token" } });
    await expect(signInWithApple()).rejects.toThrow("Invalid token");
  });
});

describe("Sign-in screen Apple button", () => {
  it("is hidden when EXPO_PUBLIC_APPLE_SIGNIN is off", async () => {
    process.env.EXPO_PUBLIC_APPLE_SIGNIN = "";
    renderSignIn();
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeOnTheScreen();
    await meSettled();
    expect(screen.queryByTestId("apple-sign-in")).toBeNull();
    expect(isAvailableAsync).not.toHaveBeenCalled();
  });

  it("is hidden when the device can't sign in with Apple", async () => {
    isAvailableAsync.mockResolvedValueOnce(false);
    renderSignIn();
    await waitFor(() => expect(isAvailableAsync).toHaveBeenCalled());
    await meSettled();
    expect(screen.queryByTestId("apple-sign-in")).toBeNull();
  });

  it("shows with the Hide My Email note and signs in with the identity token", async () => {
    renderSignIn();
    const button = await screen.findByTestId("apple-sign-in");
    expect(screen.getByText(/Hide My Email/)).toBeOnTheScreen();
    fireEvent.press(button);
    await waitFor(() =>
      expect(social).toHaveBeenCalledWith({
        provider: "apple",
        idToken: { token: "mock-identity-token", nonce: expect.any(String) },
      }),
    );
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
  });

  it("stays put without an error when the sheet is closed", async () => {
    signInAsync.mockRejectedValueOnce(Object.assign(new Error("canceled"), { code: "ERR_REQUEST_CANCELED" }));
    renderSignIn();
    fireEvent.press(await screen.findByTestId("apple-sign-in"));
    await waitFor(() => expect(signInAsync).toHaveBeenCalled());
    expect(social).not.toHaveBeenCalled();
    expect(screen.queryByText("Couldn't sign in")).toBeNull();
    await meSettled();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe("Sign-in screen in either scheme", () => {
  afterEach(() => act(() => setAppearance("system")));

  it.each(["light", "dark"] as const)(
    "draws on the %s page with Apple's button in its matching style",
    async (scheme) => {
      act(() => setAppearance(scheme));
      renderSignIn();
      const button = await screen.findByTestId("apple-sign-in");
      await meSettled();
      expect(button.props.buttonStyle).toBe(
        scheme === "dark"
          ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
          : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK,
      );
      const grounds = screen
        .UNSAFE_queryAllByType(View)
        .map((v) => StyleSheet.flatten(v.props.style)?.backgroundColor)
        .filter(Boolean);
      expect(grounds).toContain(THEME[scheme].ink.bg);
    },
  );
});
