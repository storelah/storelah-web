import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { Starters } from "@/features/apps/Starters";
import { useTemplates } from "@/lib/api/queries/templates";
import { setAppearance } from "@/ui/appearance";
import { THEME } from "@/ui/tokens";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@/lib/api/queries/templates", () => ({ useTemplates: jest.fn() }));

const template = (slug: string, name: string, isDefault = true) => ({
  slug,
  name,
  description: `${name} description`,
  starter: false,
  icon: null,
  isDefault,
});

const query = (data: unknown, extra: Record<string, unknown> = {}) => ({
  data,
  isPending: data === undefined && !extra.isError,
  isError: false,
  refetch: jest.fn(),
  ...extra,
});

beforeEach(() => mockPush.mockReset());

describe("Home with no apps", () => {
  it("shows the one Expenses card, which opens its template page, and no other button", () => {
    (useTemplates as jest.Mock).mockReturnValue(
      query({
        templates: [template("personal-finance", "Expenses"), template("wedding-budget", "Wedding budget", false)],
        mine: [],
      }),
    );
    render(<Starters />);
    expect(screen.getByText("Start with a template")).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^starter-/).map((n) => n.props.testID)).toEqual(["starter-personal-finance"]);
    expect(screen.queryByText("Wedding budget")).toBeNull();
    expect(screen.getAllByRole("button").map((b) => b.props.accessibilityLabel)).toEqual(["Expenses"]);
    expect(screen.queryByText(/customise/i)).toBeNull();
    fireEvent.press(screen.getByRole("button", { name: "Expenses" }));
    expect(mockPush).toHaveBeenCalledWith("/templates/personal-finance");
  });

  it("draws the card the sheet's full width, not half of a row", () => {
    (useTemplates as jest.Mock).mockReturnValue(
      query({ templates: [template("personal-finance", "Expenses")], mine: [] }),
    );
    render(<Starters />);
    const card = StyleSheet.flatten(screen.getByTestId("starter-personal-finance").props.style);
    expect(card.flex).toBeUndefined();
    expect(card.alignSelf).toBe("stretch");
  });

  it.each(["light", "dark"] as const)("draws the card on the page's grey in the %s scheme", (scheme) => {
    act(() => setAppearance(scheme));
    try {
      (useTemplates as jest.Mock).mockReturnValue(
        query({ templates: [template("personal-finance", "Expenses")], mine: [] }),
      );
      render(<Starters />);
      expect(screen.getByTestId("starter-personal-finance")).toHaveStyle({
        backgroundColor: THEME[scheme].ink.surface,
      });
    } finally {
      act(() => setAppearance("system"));
    }
  });

  it("draws its skeleton the full width too", () => {
    (useTemplates as jest.Mock).mockReturnValue(query(undefined));
    render(<Starters />);
    const box = StyleSheet.flatten(screen.getByTestId("starters-loading").props.style);
    expect(box?.flexDirection).not.toBe("row");
  });

  it("shows a skeleton while loading and a retry banner on error", () => {
    (useTemplates as jest.Mock).mockReturnValue(query(undefined));
    const { unmount } = render(<Starters />);
    expect(screen.getByTestId("starters-loading")).toBeOnTheScreen();
    unmount();

    const refetch = jest.fn();
    (useTemplates as jest.Mock).mockReturnValue(query(undefined, { isError: true, isPending: false, refetch }));
    render(<Starters />);
    expect(screen.getByText("Templates did not load")).toBeOnTheScreen();
    fireEvent.press(screen.getByRole("button", { name: "Try Again" }));
    expect(refetch).toHaveBeenCalled();
  });
});
