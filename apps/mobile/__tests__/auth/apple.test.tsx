// Sign in with Apple's helpers (lib/auth/apple.ts). Sign in offers Google only (round 94); these stay for an account
// that already signs in with Apple, to confirm deleting it (features/profile/DeleteAccount.tsx).
import * as AppleAuthentication from "expo-apple-authentication";
import { Platform } from "react-native";

import { appleSignInEnabled, signInWithApple } from "@/lib/auth/apple";
import { authClient } from "@/lib/auth/client";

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

const social = authClient.signIn.social as jest.Mock;
const signInAsync = AppleAuthentication.signInAsync as jest.Mock;
const ORIGINAL_FLAG = process.env.EXPO_PUBLIC_APPLE_SIGNIN;

beforeEach(() => {
  social.mockClear();
  social.mockImplementation(async () => ({ data: { token: "t" }, error: null }));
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
