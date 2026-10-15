import { render, screen } from "@testing-library/react-native";
import { Text } from "react-native";

import Home from "../app/index";
import { useSession, type SessionState } from "@/lib/auth/session";

jest.mock("@/lib/auth/session", () => ({ useSession: jest.fn() }));
jest.mock("expo-router", () => ({
  Redirect: ({ href }: { href: string }) => {
    const { Text: RNText } = jest.requireActual<{ Text: typeof Text }>("react-native");
    return <RNText>{`redirect:${href}`}</RNText>;
  },
}));

const useSessionMock = useSession as jest.Mock;
const show = (state: SessionState, error: unknown = null) => {
  useSessionMock.mockReturnValue({ state, error, me: undefined, refetch: jest.fn() });
  render(<Home />);
};

describe("Home redirects by session state", () => {
  it.each([
    ["signedOut", "/sign-in"],
    ["needsCode", "/invite"],
    ["needsConsent", "/consent"],
  ] as const)("%s goes to %s", (state, href) => {
    show(state);
    expect(screen.getByText(`redirect:${href}`)).toBeOnTheScreen();
  });

  it("shows a spinner while loading, and a retry when /api/me cannot be reached", () => {
    show("loading");
    expect(screen.getByLabelText("Loading")).toBeOnTheScreen();
    show("loading", new TypeError("offline"));
    expect(screen.getByRole("button", { name: "Try Again" })).toBeOnTheScreen();
  });

  it("ready shows the home; read-only says so", () => {
    show("ready");
    expect(screen.getByRole("header", { name: "Storelah" })).toBeOnTheScreen();
    show("readOnly");
    expect(screen.getByText("Read-only")).toBeOnTheScreen();
  });
});
