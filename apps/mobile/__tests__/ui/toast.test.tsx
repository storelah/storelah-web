import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as ReactNative from "react-native";
import { StyleSheet } from "react-native";

import { contrast } from "@storelah/shared/theme/palettes";

import { FlowToast, useFlowToast } from "../../src/features/numbers/FlowToast";
import { setAppearance } from "../../src/ui/appearance";
import { QuietToast, TOAST_SIZE, toastWidth } from "../../src/ui/Toast";
import { COLORS, FONTS, THEME, TOAST, TOAST_ACCENT } from "../../src/ui/tokens";

const style = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);
const activate = (el: ReturnType<typeof screen.getByRole>) =>
  fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "activate" } });

afterEach(() => {
  jest.restoreAllMocks();
  act(() => useFlowToast.getState().clear());
  act(() => setAppearance("system"));
});

// Round 80 (the founder, 1 Dec: "make the toast more professional ... not asking u to put colours or icons"): Sonner's
// default toast, a card with its action as an ink pill.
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
    expect(style("flow-toast").paddingRight).toBeUndefined();
    expect(StyleSheet.flatten(screen.getByText("Saved to Personal").props.style)).toMatchObject({
      fontFamily: FONTS.medium,
      fontSize: 15,
      lineHeight: 20,
      color: t.ink.ink,
    });
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.getByTestId("flow-toast").props.pointerEvents).toBe("none");
  });

  it("puts its action on the right as a 32 pt ink pill, 8 corners, 600 14/20 in the page's colour, no blue", () => {
    act(() => setAppearance(scheme));
    render(<FlowToast />);
    act(() => useFlowToast.getState().say("Done", jest.fn()));
    // The message first and growing, the action after it; the pill 12 in from the card's right edge.
    expect(style("flow-toast-words")).toMatchObject({ flex: 1 });
    expect(style("flow-toast").paddingRight).toBe(12);
    const action = style("flow-toast-undo");
    expect(action).toMatchObject({ height: 32, paddingHorizontal: 12, borderRadius: 8, backgroundColor: t.ink.ink });
    const words = StyleSheet.flatten(screen.getByText("Undo").props.style);
    expect(words).toMatchObject({ fontFamily: FONTS.semibold, fontSize: 14, lineHeight: 20, color: t.ink.bg });
    for (const blue of [COLORS.brand, TOAST_ACCENT, t.brandInk]) {
      expect(words.color).not.toBe(blue);
      expect(action.backgroundColor).not.toBe(blue);
    }
  });

  it("reads at 4.5:1 and more: the message on the card, the action's words on its pill", () => {
    expect(contrast(look.ink, look.fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(look.actionInk, look.action)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("one toast look (Sonner's default toast)", () => {
  it("is as wide as the screen less its 16 pt gutters, 360 at most", () => {
    expect(toastWidth(375)).toBe(343);
    expect(toastWidth(390)).toBe(358);
    expect(toastWidth(430)).toBe(TOAST_SIZE.maxWidth);
    jest.spyOn(ReactNative.Dimensions, "get").mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
    render(<FlowToast />);
    act(() => useFlowToast.getState().say("Changed", jest.fn()));
    expect(style("flow-toast").width).toBe(358);
  });

  it("FlowToast's Undo puts it back and closes the toast", () => {
    const undo = jest.fn();
    render(<FlowToast />);
    act(() => useFlowToast.getState().say("Changed", undo));
    expect(screen.getByTestId("flow-toast").props.pointerEvents).toBe("auto");
    act(() => activate(screen.getByRole("button", { name: "Undo" })));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("flow-toast")).toBeNull();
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
