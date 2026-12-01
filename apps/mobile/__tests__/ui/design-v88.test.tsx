// The board's design system, rounds 60 to 67 (ui/tokens.ts, ui/Icon.tsx, ui/AppBadge.tsx): the new type roles beside
// the old ones, icons' default strokes, the one app badge in the app's own colours from the template registry, Home's
// link and late inks, and the date marks the calendars draw.
import { HugeiconsIcon } from "@hugeicons/react-native";
import { render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { contrast } from "@storelah/shared/theme/palettes";

import { APP_BADGE, AppBadge } from "@/ui/AppBadge";
import { Icon, iconStroke } from "@/ui/Icon";
import {
  BLUE_POSTER,
  DATE_MARK,
  EXPENSES_POSTER,
  FONTS,
  SHELF_DARK,
  SHELF_LIGHT,
  TEXT,
  TEXT_TONE,
  TODO_POSTER,
} from "@/ui/tokens";

describe("the type roles (rounds 60 to 67)", () => {
  it("adds badge, meta, headline, title2, sectionHeading, hero and heroLong", () => {
    expect(TEXT.badge).toEqual({ fontFamily: FONTS.medium, fontSize: 12, lineHeight: 16 });
    expect(TEXT.meta).toEqual({ fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20 });
    expect(TEXT_TONE.meta).toBe("ink3");
    expect(TEXT.headline).toEqual({ fontFamily: FONTS.semibold, fontSize: 17, lineHeight: 22 });
    expect(TEXT.title2).toEqual({ fontFamily: FONTS.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.48 });
    expect(TEXT.sectionHeading).toEqual({
      fontFamily: FONTS.semibold,
      fontSize: 22,
      lineHeight: 28,
      letterSpacing: -0.2,
    });
    expect(TEXT.hero).toEqual({
      fontFamily: FONTS.semibold,
      fontSize: 51,
      lineHeight: 66,
      marginVertical: -10,
      letterSpacing: -2.04,
    });
    expect(TEXT.heroLong).toEqual({
      fontFamily: FONTS.semibold,
      fontSize: 34,
      lineHeight: 44,
      marginVertical: -6.5,
      letterSpacing: -1.36,
    });
  });

  it("keeps the old roles as they were, so screens not yet ported don't move", () => {
    expect(TEXT.body).toEqual({ fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 });
    expect(TEXT.title).toEqual({ fontFamily: FONTS.semibold, fontSize: 24, lineHeight: 30, letterSpacing: -0.48 });
  });

  it("draws page titles in Geist Bold, the one 700 role (board v103 .t-display, .aname, .tpl-t)", () => {
    expect(FONTS.bold).toBe("Geist-Bold");
    expect(TEXT.largeTitle).toEqual({ fontFamily: FONTS.bold, fontSize: 34, lineHeight: 41, letterSpacing: -0.6 });
  });
});

describe("icons' strokes", () => {
  const stroke = () => screen.UNSAFE_getByType(HugeiconsIcon).props.strokeWidth;

  it("are 1.25 at 20 pt and under, 1.5 at 24", () => {
    expect([iconStroke(14), iconStroke(16), iconStroke(20), iconStroke(24)]).toEqual([1.25, 1.25, 1.25, 1.5]);
    render(<Icon name="add" />);
    expect(stroke()).toBe(1.25);
    screen.unmount();
    render(<Icon name="add" size={24} />);
    expect(stroke()).toBe(1.5);
  });

  it("an explicit stroke still wins", () => {
    render(<Icon name="close" size={14} strokeWidth={2} />);
    expect(stroke()).toBe(2);
  });
});

describe("the app badge (round 63, App colour)", () => {
  it("takes its colours from the template registry, readable on its fill", () => {
    expect(EXPENSES_POSTER.badge).toEqual({ fill: "#0077b6", ink: "#ffffff" });
    expect(TODO_POSTER.badge).toEqual({ fill: "#ffb627", ink: "#3d1a00" });
    expect(BLUE_POSTER.badge).toEqual({ fill: "#185aff", ink: "#ffffff" });
    for (const p of [EXPENSES_POSTER, TODO_POSTER, BLUE_POSTER])
      expect(contrast(p.badge.ink, p.badge.fill)).toBeGreaterThanOrEqual(4.5);
  });

  it("is Radix Themes' Badge at size 2 (board v110, round 81): 24 high, 4 by 8 in, 4 corners, 12/16 Medium", () => {
    render(
      <>
        <AppBadge name="Expenses" templateSlug="personal-finance" testID="b-exp" />
        <AppBadge name="To-do" templateSlug="todo" testID="b-todo" />
        <AppBadge name="Gym" templateSlug={null} testID="b-other" />
      </>,
    );
    const exp = screen.getByTestId("b-exp");
    // 24 at the default text size, taller under Dynamic Type; it keeps its width unless asked to give way.
    expect(StyleSheet.flatten(exp.props.style)).toMatchObject({
      minHeight: APP_BADGE.height,
      flexShrink: 0,
      paddingVertical: 4,
      paddingHorizontal: 8,
      borderRadius: 4,
      backgroundColor: "#0077b6",
    });
    expect(StyleSheet.flatten(exp.props.style).height).toBeUndefined();
    expect(APP_BADGE).toEqual({ height: 24, padV: 4, padH: 8, radius: 4 });
    const words = screen.getByText("Expenses");
    expect(words.props.numberOfLines).toBe(1);
    expect(StyleSheet.flatten(words.props.style)).toMatchObject({
      fontFamily: FONTS.medium,
      fontSize: 12,
      lineHeight: 16,
      color: "#ffffff",
    });
    expect(StyleSheet.flatten(screen.getByTestId("b-todo").props.style).backgroundColor).toBe("#ffb627");
    expect(StyleSheet.flatten(screen.getByText("To-do").props.style).color).toBe("#3d1a00");
    expect(StyleSheet.flatten(screen.getByTestId("b-other").props.style).backgroundColor).toBe("#185aff");
  });
});

describe("Home's inks and the date marks", () => {
  it("has the link's blue and the late red, light and dark, readable on the page", () => {
    expect([SHELF_LIGHT.linkInk, SHELF_LIGHT.lateInk]).toEqual(["#0b3fc4", "#b22020"]);
    expect([SHELF_DARK.linkInk, SHELF_DARK.lateInk]).toEqual(["#b9ccff", "#f87171"]);
    for (const ink of [SHELF_LIGHT, SHELF_DARK]) {
      expect(contrast(ink.linkInk, ink.page)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(ink.lateInk, ink.page)).toBeGreaterThanOrEqual(4.5);
    }
    // Grey fills: the soft surface; the second grey only for the tile's disc and pressed states.
    expect([SHELF_LIGHT.surface, SHELF_LIGHT.surface2]).toEqual(["#f6f6f7", "#ededef"]);
    expect([SHELF_DARK.surface, SHELF_DARK.surface2]).toEqual(["#1f1f22", "#2c2c30"]);
  });

  it("marks the day in focus on a soft brand disc, a day set aside on the grey or the page", () => {
    expect(DATE_MARK.light).toEqual({
      focusBg: "#e8efff",
      focusInk: "#185aff",
      focusFont: FONTS.semibold,
      asideBg: "#ededef",
      asideOnTint: "#ffffff",
      asideInk: SHELF_LIGHT.ink,
      // Board v92: the page's white for the day in focus on a shaded cell (round 68).
      focusOnTint: "#ffffff",
    });
    expect(DATE_MARK.dark).toMatchObject({
      focusBg: "#16234a",
      focusInk: "#6b97ff",
      asideBg: "#2c2c30",
      asideOnTint: "#121214",
      asideInk: SHELF_DARK.ink,
    });
    expect(contrast(DATE_MARK.light.focusInk, DATE_MARK.light.focusBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(DATE_MARK.dark.focusInk, DATE_MARK.dark.focusBg)).toBeGreaterThanOrEqual(4.5);
    // The brand's blue on the white disc: 5.3:1.
    expect(contrast(DATE_MARK.light.focusInk, DATE_MARK.light.focusOnTint)).toBeGreaterThanOrEqual(4.5);
  });
});
