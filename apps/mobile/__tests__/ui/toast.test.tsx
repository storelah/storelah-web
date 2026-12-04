import { act, render, screen } from "@testing-library/react-native";
import * as ReactNative from "react-native";
import { StyleSheet } from "react-native";

import { contrast } from "@storelah/shared/theme/palettes";

import { FlowToast, useFlowToast } from "../../src/features/numbers/FlowToast";
import { setAppearance } from "../../src/ui/appearance";
import { QuietToast, TOAST_SIZE, toastWidth } from "../../src/ui/Toast";
import { FONTS, THEME, TOAST } from "../../src/ui/tokens";

const style = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);

afterEach(() => {
  jest.restoreAllMocks();
  act(() => useFlowToast.getState().clear());
  act(() => setAppearance("system"));
});

// Round 80 (the founder, 1 Dec: "make the toast more professional ... not asking u to put colours or icons"): Sonner's
// default toast, a card; since round 88 it carries no action (an Undo is the undo ring: undo-ring.test.tsx).
describe.each(["light", "dark"] as const)("one toast look (Sonner's default toast) in %s", (scheme) => {
  const t = THEME[scheme];
  const look = TOAST[scheme];

  it("is a card on the page's raised surface: 1 pt hairline, soft shadow, 12 corners, 12 by 16 in, over the dock", () => {
    act(() => setAppearance(scheme));
    render(<FlowToast />);
    act(() => useFlowToast.getState().say("Saved to Personal"));
    expect(look.fill).toBe(scheme === "light" ? "#ffffff" : t.ink.surface2);
    expect(style("flow-toast")).toMatchObject({
      position: "absolute",
      bottom: 112,
      alignSelf: "center",
      flexDirection: "row",
      borderRadius: 12,
      borderWidth: 1,
      borderColor: scheme === "light" ? t.ink.line : t.ink.lineStrong,
      paddingVertical: 12,
      paddingHorizontal: 16,
      backgroundColor: look.fill,
      boxShadow: "0px 4px 12px rgba(0, 0, 0, 0.1)",
    });
    expect(StyleSheet.flatten(screen.getByText("Saved to Personal").props.style)).toMatchObject({
      fontFamily: FONTS.medium,
      fontSize: 15,
      lineHeight: 20,
      color: t.ink.ink,
    });
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.getByTestId("flow-toast").props.pointerEvents).toBe("none");
  });

  it("reads at 4.5:1 and more: the message on the card", () => {
    expect(contrast(look.ink, look.fill)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("one toast look (Sonner's default toast)", () => {
  it("is as wide as the screen less its 16 pt gutters, 360 at most", () => {
    expect(toastWidth(375)).toBe(343);
    expect(toastWidth(390)).toBe(358);
    expect(toastWidth(430)).toBe(TOAST_SIZE.maxWidth);
    jest.spyOn(ReactNative.Dimensions, "get").mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
    render(<FlowToast />);
    act(() => useFlowToast.getState().say("Saved to Personal"));
    expect(style("flow-toast").width).toBe(358);
  });

  it("while a preview card draws it above its dim, the page's own steps aside, and takes it back once the card goes", () => {
    const announce = jest.spyOn(ReactNative.AccessibilityInfo, "announceForAccessibility").mockImplementation(() => {});
    // react-native's jest setup already mocks it, so earlier tests' calls are on it.
    announce.mockClear();
    const { rerender } = render(
      <>
        <FlowToast />
        <FlowToast over />
      </>,
    );
    act(() => useFlowToast.getState().say("Saved"));
    expect(screen.getAllByText("Saved")).toHaveLength(1);
    // Read out once, by the one that shows.
    expect(announce).toHaveBeenCalledTimes(1);
    rerender(<FlowToast />);
    expect(screen.getAllByText("Saved")).toHaveLength(1);
    expect(useFlowToast.getState().covered).toBe(0);
    // Taken over, not heard again.
    expect(announce).toHaveBeenCalledTimes(1);
    announce.mockRestore();
  });

  it("QuietToast takes the same look, near the bottom of its box, and never a touch", () => {
    render(<QuietToast message="Deleted" testID="quiet" />);
    expect(style("quiet")).toMatchObject({
      position: "absolute",
      bottom: 8,
      borderRadius: TOAST_SIZE.radius,
      borderWidth: 1,
      backgroundColor: TOAST.light.fill,
    });
    expect(screen.getByTestId("quiet").props.pointerEvents).toBe("none");
  });
});
