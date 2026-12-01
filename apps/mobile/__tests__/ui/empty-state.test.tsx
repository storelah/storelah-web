import { fireEvent, render, screen } from "@testing-library/react-native";
import * as ReactNative from "react-native";
import { StyleSheet } from "react-native";
import Svg, { Path } from "react-native-svg";

import { EMPTY_STATE_ART, EMPTY_STATE_SIZE, EmptyState } from "../../src/ui/EmptyState";
import { COLORS, EMPTY_STATE, ON_BRAND } from "../../src/ui/tokens";

const style = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);
const activate = (el: ReturnType<typeof screen.getByRole>) =>
  fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "activate" } });

afterEach(() => jest.restoreAllMocks());

describe("EmptyState (board v103 .es)", () => {
  it("draws the art, 72 × 64 on its bottom edge in the ink grey, hidden from assistive tech", () => {
    render(<EmptyState title="Nothing added yet" />);
    const art = screen.UNSAFE_getByType(Svg);
    expect(art.props).toMatchObject({
      width: 72,
      height: 64,
      viewBox: EMPTY_STATE_ART.viewBox,
      preserveAspectRatio: "xMidYMax meet",
      accessible: false,
      testID: "empty-state-art",
    });
    const paths = screen.UNSAFE_getAllByType(Path);
    expect(paths).toHaveLength(EMPTY_STATE_ART.paths.length);
    for (const p of paths) expect(p.props.fill).toBe(COLORS.ink3);
    // The tray's duotone fill at a fifth, its outline whole.
    expect(paths.map((p) => p.props.opacity)).toEqual([0.2, undefined]);
  });

  it("titles it 600 17/22 in the page's ink, 12 under the art, with no action by default", () => {
    render(<EmptyState title="Nothing added yet" />);
    expect(screen.getByText("Nothing added yet")).toBeTruthy();
    expect(style("empty-state-title")).toMatchObject({
      fontSize: 17,
      lineHeight: 22,
      marginTop: 12,
      color: EMPTY_STATE.light.title,
      textAlign: "center",
    });
    expect(screen.queryByRole("button")).toBeNull();
    expect(style("empty-state")).toMatchObject({ alignItems: "center", paddingVertical: 24, paddingHorizontal: 16 });
  });

  it("offers one action as a 44 pt brand pill with a +, 16 under the title, and runs it", () => {
    const onPress = jest.fn();
    render(<EmptyState title="Nothing spent yet" action={{ label: "Add a spend", onPress }} />);
    const pill = screen.getByRole("button", { name: "Add a spend" });
    expect(StyleSheet.flatten(pill.props.style)).toMatchObject({
      minHeight: 44,
      marginTop: 16,
      paddingHorizontal: 20,
      paddingLeft: 16,
      borderRadius: 999,
      backgroundColor: COLORS.brand,
    });
    expect(StyleSheet.flatten(screen.getByText("Add a spend").props.style)).toMatchObject({
      fontSize: 16,
      lineHeight: 22,
      color: ON_BRAND,
    });
    activate(pill);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("drops the + where the action doesn't add (Clear search), keeping 20 on both sides", () => {
    render(
      <EmptyState title="No matches for “taxi”" action={{ label: "Clear search", onPress: jest.fn(), plus: false }} />,
    );
    const pill = StyleSheet.flatten(screen.getByRole("button", { name: "Clear search" }).props.style);
    expect(pill.paddingHorizontal).toBe(EMPTY_STATE_SIZE.action.padX);
    expect(pill.paddingLeft).toBeUndefined();
  });

  it.each([
    ["list", { paddingTop: 20 }],
    ["sheet", { paddingTop: 12 }],
    ["timeline", { alignItems: "flex-start", paddingTop: 4, paddingBottom: 8, paddingHorizontal: 0 }],
  ] as const)("sits in a %s with its own padding", (place, expected) => {
    render(<EmptyState title="Nothing" place={place} testID="es" />);
    expect(style("es")).toMatchObject(expected);
  });

  it("sets its title left in Notifications' card column", () => {
    render(<EmptyState title="No reminders today" place="timeline" />);
    expect(style("empty-state-title").textAlign).toBe("left");
  });

  it("takes the dark page's greys in dark mode", () => {
    jest.spyOn(ReactNative, "useColorScheme").mockReturnValue("dark");
    render(<EmptyState title="Nothing added yet" />);
    for (const p of screen.UNSAFE_getAllByType(Path)) expect(p.props.fill).toBe(EMPTY_STATE.dark.art);
    expect(style("empty-state-title").color).toBe(EMPTY_STATE.dark.title);
    expect(EMPTY_STATE.dark).toEqual({ art: "#7d7d87", title: "#f4f4f5" });
  });
});
