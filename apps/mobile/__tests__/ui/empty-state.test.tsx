import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as ReactNative from "react-native";
import { StyleSheet } from "react-native";
import Svg, { Path } from "react-native-svg";

import { setAppearance } from "../../src/ui/appearance";
import { EMPTY_STATE_ART, EMPTY_STATE_SIZE, EmptyState } from "../../src/ui/EmptyState";
import { Icon } from "../../src/ui/Icon";
import { COLORS, EMPTY_STATE, RADII, SYSTEM_GRAY_3, THEME, ThemeInkProvider } from "../../src/ui/tokens";

const style = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);
const activate = (el: ReturnType<typeof screen.getByRole>) =>
  fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "activate" } });

afterEach(() => jest.restoreAllMocks());

describe("EmptyState (board v112 .es)", () => {
  it("draws Phosphor's Tray, Thin, 72 × 64 on its bottom edge in systemGray3, hidden from assistive tech", () => {
    render(<EmptyState title="Nothing added yet" />);
    const art = screen.UNSAFE_getByType(Svg);
    expect(art.props).toMatchObject({
      width: 72,
      height: 64,
      viewBox: "0 0 256 256",
      preserveAspectRatio: "xMidYMax meet",
      accessible: false,
      testID: "empty-state-art",
    });
    const paths = screen.UNSAFE_getAllByType(Path);
    expect(paths.map((p) => p.props.d)).toEqual(EMPTY_STATE_ART.paths);
    // Outlines only, 8 on 256 (2 pt at 64), round ends and joins: Phosphor's raw/thin/tray-thin.svg.
    for (const p of paths) {
      expect(p.props).toMatchObject({
        fill: "none",
        stroke: SYSTEM_GRAY_3.light,
        strokeWidth: 8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      });
    }
    expect(EMPTY_STATE.light.art).toBe("#c7c7cc");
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

  // Round 80's grey button; round 88 leaves it only to a search's Clear search, with no "+".
  describe("its one action, Clear search, the app's grey button, in light and dark", () => {
    afterEach(() => act(() => setAppearance("system")));

    it.each(["light", "dark"] as const)(
      "a 44 pt default grey button (RADII.md corners), its words in the ink, 16 under the title, in %s",
      (scheme) => {
        act(() => setAppearance(scheme));
        const t = THEME[scheme];
        const onPress = jest.fn();
        render(
          <ThemeInkProvider>
            <EmptyState title="No matches for “taxi”" action={{ label: "Clear search", onPress }} />
          </ThemeInkProvider>,
        );
        const pill = screen.getByRole("button", { name: "Clear search" });
        expect(StyleSheet.flatten(pill.props.style)).toMatchObject({
          minHeight: 44,
          marginTop: 16,
          paddingHorizontal: EMPTY_STATE_SIZE.action.padX,
          borderRadius: RADII.md,
          backgroundColor: t.ink.surface,
        });
        expect(StyleSheet.flatten(pill.props.style).backgroundColor).not.toBe(COLORS.brand);
        expect(StyleSheet.flatten(pill.props.style).paddingLeft).toBeUndefined();
        expect(StyleSheet.flatten(screen.getByText("Clear search").props.style)).toMatchObject({
          fontSize: 16,
          lineHeight: 22,
          color: t.ink.ink,
        });
        expect(screen.UNSAFE_queryByType(Icon)).toBeNull();
        activate(pill);
        expect(onPress).toHaveBeenCalledTimes(1);
      },
    );
  });

  // Round 87: the same room above and below in a card, a list or a sheet; in the middle of a page of its own.
  it.each([
    ["block", { paddingVertical: 24, paddingHorizontal: 16 }],
    ["alone", { flexGrow: 1, justifyContent: "center", paddingVertical: 24 }],
    ["timeline", { alignItems: "flex-start", paddingTop: 4, paddingBottom: 4, paddingHorizontal: 0 }],
  ] as const)("sits %s with its own room", (place, expected) => {
    render(<EmptyState title="Nothing" place={place} testID="es" />);
    expect(style("es")).toMatchObject(expected);
  });

  it("sets its title left in Notifications' card column", () => {
    render(<EmptyState title="No reminders today" place="timeline" />);
    expect(style("empty-state-title").textAlign).toBe("left");
  });

  it("takes systemGray3's dark and the dark page's ink in dark mode", () => {
    jest.spyOn(ReactNative, "useColorScheme").mockReturnValue("dark");
    render(<EmptyState title="Nothing added yet" />);
    for (const p of screen.UNSAFE_getAllByType(Path)) expect(p.props.stroke).toBe(EMPTY_STATE.dark.art);
    expect(style("empty-state-title").color).toBe(EMPTY_STATE.dark.title);
    expect(EMPTY_STATE.dark).toEqual({ art: "#48484a", title: "#f4f4f5" });
  });
});
