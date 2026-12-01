import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import { ActionSheetIOS, Alert } from "react-native";

import DeleteAccountScreen from "../../app/settings/delete-account";

import { DeleteAccount } from "@/features/profile/DeleteAccount";
import { useMe } from "@/lib/api/queries/me";
import { authClient } from "@/lib/auth/client";
import { registerOutbox } from "@/lib/auth/sign-out";
import { setAppearance } from "@/ui/appearance";
import { PAGE_DARK_INK, THEME, ThemeInkProvider } from "@/ui/tokens";

// Node's crypto, typed here because the app's tsconfig has no Node types.
type NodeCrypto = {
  createHash(alg: string): { update(data: string): { digest(enc: "hex"): string } };
  randomBytes(n: number): Uint8Array;
};

jest.mock("@/lib/auth/client", () => ({
  authClient: {
    getCookie: jest.fn(async () => ""),
    signOut: jest.fn(async () => ({})),
    deleteUser: jest.fn(),
    getSession: jest.fn(),
    listAccounts: jest.fn(),
    signIn: { social: jest.fn() },
  },
}));
// signInWithApple hashes a random nonce; Node's crypto stands in for expo-crypto.
jest.mock("expo-crypto", () => {
  const nodeCrypto = jest.requireActual<NodeCrypto>("crypto");
  return {
    CryptoDigestAlgorithm: { SHA256: "SHA-256" },
    getRandomBytes: (n: number) => new Uint8Array(nodeCrypto.randomBytes(n)),
    digestStringAsync: async (_alg: string, data: string) => nodeCrypto.createHash("sha256").update(data).digest("hex"),
  };
});
jest.mock("@/lib/api/queries/me", () => ({ useMe: jest.fn() }));
const mockReplace = jest.fn();
jest.mock("expo-router", () => ({ router: { replace: (...a: unknown[]) => mockReplace(...a) } }));

const deleteUser = authClient.deleteUser as unknown as jest.Mock;
const social = authClient.signIn.social as unknown as jest.Mock;
const getSession = authClient.getSession as unknown as jest.Mock;
const listAccounts = authClient.listAccounts as unknown as jest.Mock;
const signInAsync = AppleAuthentication.signInAsync as jest.Mock;
const accounts = (...providers: string[]) => ({
  data: providers.map((providerId, i) => ({ id: `a${i}`, providerId, accountId: `${providerId}-sub`, userId: "u1" })),
  error: null,
});
const ORIGINAL_FLAG = process.env.EXPO_PUBLIC_APPLE_SIGNIN;
const EXPIRED = { data: null, error: { code: "SESSION_EXPIRED", message: "Session expired.", status: 400 } };
const OK = { data: { success: true }, error: null };

let alert: jest.SpiedFunction<typeof Alert.alert>;
beforeEach(() => {
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_APPLE_SIGNIN = "1";
  listAccounts.mockResolvedValue(accounts("google"));
  alert = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => {
    // Confirm a destructive Alert, or dismiss an informational one with its only button.
    (buttons?.find((b) => b.style === "destructive") ?? buttons?.[0])?.onPress?.();
  });
});
afterEach(() => {
  act(() => setAppearance("system"));
  alert.mockRestore();
  process.env.EXPO_PUBLIC_APPLE_SIGNIN = ORIGINAL_FLAG;
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DeleteAccount userId="u1" />
    </QueryClientProvider>,
  );
}

const button = () => screen.getByTestId("delete-account");

function confirmDelete() {
  fireEvent.changeText(screen.getByTestId("delete-confirm"), "DELETE");
  fireEvent.press(button());
}

describe("Delete account", () => {
  it.each(["light", "dark"] as const)("draws its field, placeholder and keyboard in the %s scheme", (scheme) => {
    act(() => setAppearance(scheme));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ThemeInkProvider>
          <DeleteAccount userId="u1" />
        </ThemeInkProvider>
      </QueryClientProvider>,
    );
    const t = THEME[scheme];
    const field = screen.getByTestId("delete-confirm");
    expect(field).toHaveStyle({ borderColor: t.ink.lineStrong, color: t.ink.ink });
    expect(field.props.placeholderTextColor).toBe(t.placeholder);
    expect(field.props.keyboardAppearance).toBe(scheme);
    if (scheme === "dark") expect(t.ink).toBe(PAGE_DARK_INK);
  });

  it("refuses in a read-only session", () => {
    (useMe as jest.Mock).mockReturnValue({ data: { user: { id: "u1" }, readOnly: true } });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DeleteAccountScreen />
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("delete-account-readonly")).toBeOnTheScreen();
    expect(screen.queryByTestId("delete-account")).toBeNull();
  });

  it("stays disabled until DELETE is typed", () => {
    show();
    expect(button()).toBeDisabled();
    fireEvent.changeText(screen.getByTestId("delete-confirm"), "delete");
    expect(button()).toBeDisabled();
    fireEvent.changeText(screen.getByTestId("delete-confirm"), "DELETE");
    expect(button()).toBeEnabled();
    expect(screen.getByText(/every template you published/)).toBeOnTheScreen();
  });

  it("asks once more, deletes, then wipes the device", async () => {
    const wipe = jest.fn();
    const unregister = registerOutbox({ pendingCount: () => 0, wipe });
    deleteUser.mockResolvedValue(OK);
    show();
    fireEvent.changeText(screen.getByTestId("delete-confirm"), "DELETE");
    fireEvent.press(button());
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/sign-in"));
    expect(alert).toHaveBeenCalledTimes(2);
    expect(alert).toHaveBeenNthCalledWith(
      1,
      "Delete Your Account?",
      expect.any(String),
      expect.any(Array),
      expect.anything(),
    );
    expect(alert).toHaveBeenNthCalledWith(
      2,
      "Account Deleted",
      expect.stringMatching(/deleted/),
      expect.any(Array),
      expect.anything(),
    );
    // The confirmation comes before the device is wiped and the sign-in wall shows.
    expect(alert.mock.invocationCallOrder[1]!).toBeLessThan(wipe.mock.invocationCallOrder[0]!);
    expect(deleteUser).toHaveBeenCalledTimes(1);
    expect(wipe).toHaveBeenCalled();
    expect(authClient.signOut).toHaveBeenCalled();
    unregister();
  });

  it("does nothing when the Alert is cancelled", async () => {
    alert.mockImplementation((_t, _m, buttons) => buttons?.find((b) => b.style === "cancel")?.onPress?.());
    show();
    fireEvent.changeText(screen.getByTestId("delete-confirm"), "DELETE");
    fireEvent.press(button());
    await waitFor(() => expect(alert).toHaveBeenCalled());
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("re-signs in with Google on SESSION_EXPIRED and retries once", async () => {
    deleteUser.mockResolvedValueOnce(EXPIRED).mockResolvedValueOnce(OK);
    social.mockResolvedValue({ data: { redirect: true }, error: null });
    getSession.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    show();
    fireEvent.changeText(screen.getByTestId("delete-confirm"), "DELETE");
    fireEvent.press(button());
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/sign-in"));
    expect(social).toHaveBeenCalledWith(expect.objectContaining({ provider: "google" }));
    expect(deleteUser).toHaveBeenCalledTimes(2);
  });

  it("stops and reports when the session is still expired after re-auth", async () => {
    deleteUser.mockResolvedValue(EXPIRED);
    social.mockResolvedValue({ data: { redirect: true }, error: null });
    getSession.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    show();
    fireEvent.changeText(screen.getByTestId("delete-confirm"), "DELETE");
    fireEvent.press(button());
    expect(await screen.findByText(/Sign in with Google again/)).toBeOnTheScreen();
    expect(deleteUser).toHaveBeenCalledTimes(2);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("never deletes a different account that signed in during re-auth", async () => {
    deleteUser.mockResolvedValueOnce(EXPIRED);
    social.mockResolvedValue({ data: { redirect: true }, error: null });
    getSession.mockResolvedValue({ data: { user: { id: "someone-else" } }, error: null });
    show();
    fireEvent.changeText(screen.getByTestId("delete-confirm"), "DELETE");
    fireEvent.press(button());
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/sign-in"));
    expect(deleteUser).toHaveBeenCalledTimes(1);
    expect(authClient.signOut).toHaveBeenCalled();
    expect(alert).toHaveBeenLastCalledWith(
      "Nothing Was Deleted",
      expect.stringContaining("different Google account"),
      expect.any(Array),
      expect.anything(),
    );
    // The user is told before the session ends.
    const told = alert.mock.invocationCallOrder[alert.mock.invocationCallOrder.length - 1]!;
    expect(told).toBeLessThan((authClient.signOut as jest.Mock).mock.invocationCallOrder[0]!);
  });

  describe("Apple account", () => {
    it("confirms an Apple-only account with the Apple sheet, then deletes", async () => {
      listAccounts.mockResolvedValue(accounts("apple"));
      deleteUser.mockResolvedValueOnce(EXPIRED).mockResolvedValueOnce(OK);
      social.mockResolvedValue({ data: { token: "t" }, error: null });
      getSession.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
      show();
      confirmDelete();
      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/sign-in"));
      // The Apple sheet got the nonce's hash, and the server the identity token with the nonce: never Google.
      expect(signInAsync).toHaveBeenCalledWith(
        expect.objectContaining({ nonce: expect.stringMatching(/^[0-9a-f]{64}$/) }),
      );
      expect(social).toHaveBeenCalledTimes(1);
      expect(social).toHaveBeenCalledWith({
        provider: "apple",
        idToken: { token: "mock-identity-token", nonce: expect.any(String) },
      });
      expect(deleteUser).toHaveBeenCalledTimes(2);
      expect(alert).toHaveBeenLastCalledWith(
        "Account Deleted",
        expect.any(String),
        expect.any(Array),
        expect.anything(),
      );
    });

    it("leaves the user signed in with nothing deleted when the Apple sheet is closed", async () => {
      listAccounts.mockResolvedValue(accounts("apple"));
      deleteUser.mockResolvedValueOnce(EXPIRED);
      signInAsync.mockRejectedValueOnce(Object.assign(new Error("canceled"), { code: "ERR_REQUEST_CANCELED" }));
      show();
      confirmDelete();
      await waitFor(() => expect(signInAsync).toHaveBeenCalled());
      await waitFor(() => expect(button()).toBeEnabled());
      expect(deleteUser).toHaveBeenCalledTimes(1);
      expect(social).not.toHaveBeenCalled();
      expect(authClient.signOut).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
      expect(screen.queryByText("Not deleted")).toBeNull();
    });

    it("signs out without deleting when the Apple sheet signs in a different account", async () => {
      listAccounts.mockResolvedValue(accounts("apple"));
      deleteUser.mockResolvedValueOnce(EXPIRED);
      social.mockResolvedValue({ data: { token: "t" }, error: null });
      getSession.mockResolvedValue({ data: { user: { id: "someone-else" } }, error: null });
      show();
      confirmDelete();
      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/sign-in"));
      expect(deleteUser).toHaveBeenCalledTimes(1);
      expect(authClient.signOut).toHaveBeenCalled();
      expect(alert).toHaveBeenLastCalledWith(
        "Nothing Was Deleted",
        "That was a different Apple Account. Nothing was deleted.",
        expect.any(Array),
        expect.anything(),
      );
    });

    it("asks for Apple again when the session is still expired", async () => {
      listAccounts.mockResolvedValue(accounts("apple"));
      deleteUser.mockResolvedValue(EXPIRED);
      social.mockResolvedValue({ data: { token: "t" }, error: null });
      getSession.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
      show();
      confirmDelete();
      expect(await screen.findByText("Sign in with Apple again to confirm it's you.")).toBeOnTheScreen();
      expect(deleteUser).toHaveBeenCalledTimes(2);
      expect(mockReplace).not.toHaveBeenCalled();
    });

    it("can't confirm an Apple-only account where Sign in with Apple is off", async () => {
      process.env.EXPO_PUBLIC_APPLE_SIGNIN = "";
      listAccounts.mockResolvedValue(accounts("apple"));
      deleteUser.mockResolvedValueOnce(EXPIRED);
      show();
      confirmDelete();
      expect(await screen.findByText(/signs in with Apple, which isn't available here/)).toBeOnTheScreen();
      expect(social).not.toHaveBeenCalled();
      expect(signInAsync).not.toHaveBeenCalled();
      expect(authClient.signOut).not.toHaveBeenCalled();
    });

    describe("linked to Google too", () => {
      let sheet: jest.SpiedFunction<typeof ActionSheetIOS.showActionSheetWithOptions>;
      const pick = (index: number) => sheet.mockImplementation((_options, callback) => callback(index));
      beforeEach(() => {
        listAccounts.mockResolvedValue(accounts("google", "apple"));
        sheet = jest.spyOn(ActionSheetIOS, "showActionSheetWithOptions");
        social.mockResolvedValue({ data: { token: "t" }, error: null });
        getSession.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
      });
      afterEach(() => sheet.mockRestore());

      it("offers both and confirms with the one picked", async () => {
        pick(1);
        deleteUser.mockResolvedValueOnce(EXPIRED).mockResolvedValueOnce(OK);
        show();
        confirmDelete();
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/sign-in"));
        expect(sheet).toHaveBeenCalledWith(
          expect.objectContaining({
            options: ["Confirm with Apple", "Confirm with Google", "Cancel"],
            cancelButtonIndex: 2,
          }),
          expect.any(Function),
        );
        expect(social).toHaveBeenCalledWith(expect.objectContaining({ provider: "google" }));
        expect(signInAsync).not.toHaveBeenCalled();
        expect(deleteUser).toHaveBeenCalledTimes(2);
      });

      it("confirms with Apple when Apple is picked", async () => {
        pick(0);
        deleteUser.mockResolvedValueOnce(EXPIRED).mockResolvedValueOnce(OK);
        show();
        confirmDelete();
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/sign-in"));
        expect(signInAsync).toHaveBeenCalled();
        expect(social).toHaveBeenCalledWith(expect.objectContaining({ provider: "apple" }));
      });

      it("does nothing when the choice is cancelled", async () => {
        pick(2);
        deleteUser.mockResolvedValueOnce(EXPIRED);
        show();
        confirmDelete();
        await waitFor(() => expect(sheet).toHaveBeenCalled());
        await waitFor(() => expect(button()).toBeEnabled());
        expect(social).not.toHaveBeenCalled();
        expect(signInAsync).not.toHaveBeenCalled();
        expect(deleteUser).toHaveBeenCalledTimes(1);
        expect(authClient.signOut).not.toHaveBeenCalled();
      });
    });
  });
});
