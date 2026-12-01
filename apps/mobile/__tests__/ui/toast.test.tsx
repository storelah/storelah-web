import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as ReactNative from "react-native";
import { StyleSheet } from "react-native";

import { FlowToast, useFlowToast } from "../../src/features/numbers/FlowToast";
import { QuietToast, TOAST_SIZE } from "../../src/ui/Toast";
import { COLORS, TOAST, TOAST_ACCENT } from "../../src/ui/tokens";

const style = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);
const activate = (el: ReturnType<typeof screen.getByRole>) =>
  fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "activate" } });

afterEach(() => {
  jest.restoreAllMocks();
  act(() => useFlowToast.getState().clear());
});

describe("one toast look (board .toast, round 54)", () => {
  it("FlowToast is the ink with white words, 12 corners, over the dock", () => {
    render(<FlowToast />);
    act(() => useFlowToast.getState().say("Saved to Personal"));
    expect(style("flow-toast")).toMatchObject({
      position: "absolute",
      bottom: 112,
      borderRadius: 12,
      paddingVertical: 10,
      paddingHorizontal: 16,
      backgroundColor: COLORS.ink,
    });
    expect(StyleSheet.flatten(screen.getByText("Saved to Personal").props.style)).toMatchObject({
      fontSize: 16,
      lineHeight: 22,
      color: COLORS.bg,
    });
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.getByTestId("flow-toast").props.pointerEvents).toBe("none");
  });

  it("FlowToast's Undo puts it back and closes the toast", () => {
    const undo = jest.fn();
    render(<FlowToast />);
    act(() => useFlowToast.getState().say("Changed", undo));
    expect(StyleSheet.flatten(screen.getByText("Undo").props.style).color).toBe(TOAST_ACCENT);
    expect(screen.getByTestId("flow-toast").props.pointerEvents).toBe("auto");
    act(() => activate(screen.getByRole("button", { name: "Undo" })));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("flow-toast")).toBeNull();
  });

  it("QuietToast takes the same look, near the bottom of its box, and never a touch", () => {
    render(<QuietToast message="Deleted" testID="quiet" />);
    expect(style("quiet")).toMatchObject({
      position: "absolute",
      bottom: 8,
      borderRadius: TOAST_SIZE.radius,
      backgroundColor: COLORS.ink,
    });
    expect(screen.getByTestId("quiet").props.pointerEvents).toBe("none");
  });

  it("turns light on dark mode, Undo in the brand blue", () => {
    jest.spyOn(ReactNative, "useColorScheme").mockReturnValue("dark");
    render(<FlowToast />);
    act(() => useFlowToast.getState().say("Changed", jest.fn()));
    expect(style("flow-toast").backgroundColor).toBe(TOAST.dark.fill);
    expect(TOAST.dark).toEqual({ fill: "#f4f4f5", ink: "#121214", undo: COLORS.brand });
    expect(StyleSheet.flatten(screen.getByText("Undo").props.style).color).toBe(COLORS.brand);
  });
});
