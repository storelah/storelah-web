import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";

import DeleteAccountScreen from "../../app/settings/delete-account";

import { DeleteAccount } from "@/features/profile/DeleteAccount";
import { useMe } from "@/lib/api/queries/me";
import { authClient } from "@/lib/auth/client";
import { registerOutbox } from "@/lib/auth/sign-out";

jest.mock("@/lib/auth/client", () => ({
  authClient: {
    getCookie: jest.fn(async () => ""),
    signOut: jest.fn(async () => ({})),
    deleteUser: jest.fn(),
    getSession: jest.fn(),
    signIn: { social: jest.fn() },
  },
}));
jest.mock("@/lib/api/queries/me", () => ({ useMe: jest.fn() }));
const mockReplace = jest.fn();
jest.mock("expo-router", () => ({ router: { replace: (...a: unknown[]) => mockReplace(...a) } }));

const deleteUser = authClient.deleteUser as unknown as jest.Mock;
const social = authClient.signIn.social as unknown as jest.Mock;
const getSession = authClient.getSession as unknown as jest.Mock;
const EXPIRED = { data: null, error: { code: "SESSION_EXPIRED", message: "Session expired.", status: 400 } };
const OK = { data: { success: true }, error: null };

let alert: jest.SpiedFunction<typeof Alert.alert>;
beforeEach(() => {
  jest.clearAllMocks();
  alert = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => {
    // Confirm a destructive Alert, or dismiss an informational one with its only button.
    (buttons?.find((b) => b.style === "destructive") ?? buttons?.[0])?.onPress?.();
  });
});
afterEach(() => alert.mockRestore());

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DeleteAccount userId="u1" />
    </QueryClientProvider>,
  );
}

const button = () => screen.getByTestId("delete-account");

describe("Delete account", () => {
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
});
