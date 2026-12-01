import * as Haptics from "expo-haptics";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AccessibilityInfo, Platform } from "react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";

import { mixHex } from "@storelah/shared/theme/chart";

import { BANNER_TONES, Banner } from "../../src/ui/Banner";
import { Button } from "../../src/ui/Button";
import { ListRow } from "../../src/ui/ListRow";
import { PressableScale } from "../../src/ui/Pressable";
import { Text } from "../../src/ui/Text";
import { COLORS, ON_BRAND, THEME } from "../../src/ui/tokens";

const activate = (el: ReturnType<typeof screen.getByRole>) =>
  fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "activate" } });

const tap = (testId: string) =>
  fireGestureHandler(getByGestureTestId(testId), [
    { state: State.BEGAN },
    { state: State.ACTIVE },
    { state: State.END },
  ]);

describe("pressables", () => {
  it("every pressable primitive exposes a role and a label", () => {
    const noop = () => {};
    render(
      <>
        <Button label="Save" onPress={noop} />
        <ListRow title="Usage" value="3" onPress={noop} />
        <ListRow title="Website" onPress={noop} accessibilityRole="link" />
        <Banner tone="bad" title="Upload failed" action={{ label: "Retry", onPress: noop }} onDismiss={noop} />
        <PressableScale onPress={noop} accessibilityRole="switch" accessibilityLabel="Colour">
          <Text>Colour</Text>
        </PressableScale>
      </>,
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Usage, 3" })).toBeOnTheScreen();
    expect(screen.getByRole("link", { name: "Website" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Retry" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeOnTheScreen();
    expect(screen.getByRole("switch", { name: "Colour" })).toBeOnTheScreen();
  });

  describe("urgent banner announcements", () => {
    const os = Platform.OS;
    const setOS = (value: typeof Platform.OS) => Object.defineProperty(Platform, "OS", { value, configurable: true });
    let announce: jest.SpyInstance;
    beforeEach(() => {
      announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => {});
      announce.mockClear(); // react-native's jest setup already mocks it, so earlier tests' calls are on it
    });
    afterEach(() => {
      announce.mockRestore();
      setOS(os);
    });

    it("is announced once on iOS, and again only when its text changes", () => {
      setOS("ios");
      const { rerender } = render(<Banner tone="bad" title="Upload failed" message="Uploading" />);
      rerender(<Banner tone="bad" title="Upload failed" message="Uploading" />);
      expect(announce).toHaveBeenCalledTimes(1);
      rerender(<Banner tone="bad" title="Upload failed" message="Check your connection." />);
      expect(announce).toHaveBeenCalledTimes(2);
      expect(announce).toHaveBeenLastCalledWith("Upload failed. Check your connection.");
    });

    it("is left to the assertive live region on Android", () => {
      setOS("android");
      const { rerender } = render(<Banner tone="bad" title="Upload failed" message="Uploading" testID="b" />);
      rerender(<Banner tone="bad" title="Upload failed" message="Check your connection." testID="b" />);
      expect(announce).not.toHaveBeenCalled();
      expect(screen.getByTestId("b").props.accessibilityLiveRegion).toBe("assertive");
    });
  });

  it("a tap commits once and fires its haptic once", async () => {
    const onPress = jest.fn();
    render(<Button label="Save" onPress={onPress} haptic="light" testID="save" />);
    tap("save");
    // The commit hops from the gesture worklet back to the JS thread (a microtask under the worklets mock).
    await act(async () => {});
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
  });

  it("assistive tech activates it through the activate action", () => {
    const onPress = jest.fn();
    render(<Button label="Save" onPress={onPress} haptic="selection" />);
    activate(screen.getByRole("button", { name: "Save" }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
  });

  it("a loading button is busy, keeps its name, and ignores presses", () => {
    const onPress = jest.fn();
    render(<Button label="Save" onPress={onPress} loading />);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toBeBusy();
    expect(button).toBeDisabled();
    activate(button);
    expect(onPress).not.toHaveBeenCalled();
  });
  it("a visual under 44 pt gets the difference as hit slop on the view itself", () => {
    render(
      <PressableScale
        onPress={() => {}}
        accessibilityRole="button"
        accessibilityLabel="Close"
        style={{ width: 16, height: 16 }}
      >
        <Text>x</Text>
      </PressableScale>,
    );
    const view = screen.getByRole("button", { name: "Close" });
    expect(view.props.hitSlop).toBe(0);
    fireEvent(view, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 16, height: 16 } } });
    expect(screen.getByRole("button", { name: "Close" }).props.hitSlop).toBe(14);
  });

  it("a list row's value is real content, so it renders in ink2 (4.5:1 or better), not ink3", () => {
    render(<ListRow title="Usage" value="3 of 10" onPress={() => {}} testID="usage" />);
    expect(screen.getByTestId("usage-value")).toHaveStyle({ color: COLORS.ink2 });
    expect(screen.getByText("3 of 10")).not.toHaveStyle({ color: COLORS.ink3 });
  });
});

describe("the soft and brand buttons (the app's default grey button, board `.es-btn`, `.sv-b`)", () => {
  it("is the page's soft grey, 44 high with 14 corners, its words Geist Medium 16/22 in the ink, an 18 icon 6 before", () => {
    const icon = jest.fn(() => null);
    render(<Button label="Edit" variant="soft" icon={icon} onPress={() => {}} testID="b" />);
    expect(screen.getByTestId("b")).toHaveStyle({
      minHeight: 44,
      borderRadius: 14,
      borderWidth: 0,
      paddingHorizontal: 16,
      paddingLeft: 12,
      backgroundColor: THEME.light.ink.surface,
    });
    expect(screen.getByText("Edit")).toHaveStyle({
      color: THEME.light.ink.ink,
      fontFamily: "Geist-Medium",
      fontSize: 16,
      lineHeight: 22,
    });
    expect(icon).toHaveBeenCalledWith(THEME.light.ink.ink, 18);
  });

  it("fills in the brand blue with white words, SemiBold when it ends a sheet, and fades to 45% over the page when off", () => {
    const done = jest.fn();
    const { rerender } = render(<Button label="Done" variant="brand" strong onPress={done} testID="b" />);
    expect(screen.getByTestId("b")).toHaveStyle({ backgroundColor: THEME.light.brand });
    expect(screen.getByText("Done")).toHaveStyle({ color: ON_BRAND, fontFamily: "Geist-SemiBold" });
    rerender(<Button label="Done" variant="brand" strong disabled onPress={done} testID="b" />);
    // The board's opacity .45, drawn in colour: the press feedback owns the opacity channel under Reduce Motion.
    expect(screen.getByTestId("b")).toHaveStyle({
      backgroundColor: mixHex(THEME.light.brand, THEME.light.ink.bg, 0.45),
    });
    expect(screen.getByTestId("b").props.accessibilityState).toMatchObject({ disabled: true });
    activate(screen.getByTestId("b"));
    expect(done).not.toHaveBeenCalled();
  });
});

describe("banner tones", () => {
  it("gives each of the four tones its own icon, so colour never carries the meaning alone", () => {
    const icons = Object.values(BANNER_TONES).map((t) => t.icon);
    expect(icons).toHaveLength(4);
    expect(new Set(icons).size).toBe(4);
  });
});
