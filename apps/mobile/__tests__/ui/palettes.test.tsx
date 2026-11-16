// The apps' palettes (ui/tokens.ts, `poc.html` v70 .appcard, .apage.app-hd) and what's drawn in them: the steps the
// board gives, white words at 4.5:1 where they sit, each look's palette, the rings' radii, and Home's apps page's
// neutrals in light and dark (its late badge 4.5:1 on its grey). Also the rings themselves (ui/PaletteRings.tsx).
import { render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { mixHex } from "@storelah/shared/theme/chart";
import { contrast } from "@storelah/shared/theme/palettes";

import { PaletteRings } from "@/ui/PaletteRings";
import {
  BLUE_LOOK,
  COLORS,
  EXPENSES_LOOK,
  EXPENSES_PALETTE,
  lookOf,
  RINGS,
  TODO_LOOK,
  TODO_PALETTE,
  UP_NEXT_DARK,
  UP_NEXT_LIGHT,
} from "@/ui/tokens";

describe("palettes", () => {
  it("are the board's: Expenses' Ocean Breeze and To-do's oranges, darkest first", () => {
    expect(EXPENSES_PALETTE.steps).toEqual(["#03045e", "#0077b6", "#00b4d8", "#90e0ef", "#caf0f8"]);
    expect(TODO_PALETTE.steps).toEqual(["#cc5803", "#e2711d", "#ff9505", "#ffb627", "#ffc971"]);
  });

  it("belong to each app's look, so its Home card and its header share them", () => {
    expect(lookOf("personal-finance").palette).toBe(EXPENSES_PALETTE);
    expect(lookOf("todo").palette).toBe(TODO_PALETTE);
    expect(EXPENSES_LOOK.palette).toBe(EXPENSES_PALETTE);
    expect(TODO_LOOK.palette).toBe(TODO_PALETTE);
    expect(lookOf("gym")).toBe(BLUE_LOOK);
    // The receipts keep their own colours.
    expect(EXPENSES_LOOK.paper).toBe(COLORS.paperExpenses);
    expect(TODO_LOOK.paper).toBe(COLORS.paperTodo);
  });

  it("put white words at 4.5:1: on navy as it is, on the orange with its shade on the text side", () => {
    expect(contrast(COLORS.paperInk, EXPENSES_PALETTE.steps[0])).toBeGreaterThan(17);
    expect(contrast(COLORS.paperInk, TODO_PALETTE.steps[0])).toBeLessThan(4.5);
    // 12% black over the orange where the words are.
    expect(contrast(COLORS.paperInk, mixHex("#000000", TODO_PALETTE.steps[0], 0.12))).toBeGreaterThanOrEqual(4.5);
    expect(TODO_PALETTE.shade).toContain("rgba(0, 0, 0, 0.12)");
  });

  it("give the header's Overview | Data track white 16% on navy, black 18% on the orange: white words 4.5:1", () => {
    expect(EXPENSES_PALETTE.track).toBe("rgba(255, 255, 255, 0.16)");
    expect(TODO_PALETTE.track).toBe("rgba(0, 0, 0, 0.18)");
    expect(contrast(COLORS.paperInk, mixHex("#ffffff", EXPENSES_PALETTE.steps[0], 0.16))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(COLORS.paperInk, mixHex("#000000", TODO_PALETTE.steps[0], 0.18))).toBeGreaterThanOrEqual(4.5);
  });

  it("ripple in at the board's radii", () => {
    expect(RINGS.upNext).toEqual([55, 44, 33, 22, 11]);
    expect(RINGS.appCard).toEqual([68, 52, 36, 20]);
    expect(RINGS.header).toEqual([100, 76, 52, 28]);
  });
});

describe("Home's apps page's neutrals", () => {
  it("are the board's grey panel, white pill and card, light and dark", () => {
    expect(UP_NEXT_LIGHT).toMatchObject({
      panel: "#f2f2f4",
      pill: "#ffffff",
      card: "#ffffff",
      rim: "#e5e5e8",
      badge: "#f0f0f2",
      button: "#f6f6f7",
    });
    expect(UP_NEXT_DARK).toMatchObject({
      panel: "#1b1b1e",
      card: "#26262b",
      rim: "rgba(255, 255, 255, 0.14)",
      button: "#2c2c30",
    });
  });

  it("read a late badge's red words at 4.5:1 on its grey", () => {
    expect(contrast(UP_NEXT_LIGHT.late, UP_NEXT_LIGHT.badge)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(UP_NEXT_DARK.late, UP_NEXT_DARK.badge)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("PaletteRings", () => {
  it("draws a circle per step centred on the corner, largest first, so each smaller one sits over it", () => {
    render(<PaletteRings colors={EXPENSES_PALETTE.steps.slice(1)} radii={RINGS.appCard} testID="rings" />);
    const rings = screen.getByTestId("rings", { includeHiddenElements: true }).props.children as {
      props: { style: unknown };
    }[];
    expect(
      rings.map((r) => {
        const s = StyleSheet.flatten(r.props.style as never) as Record<string, unknown>;
        return [s.width, s.right, s.top, s.backgroundColor];
      }),
    ).toEqual([
      [136, -68, -68, "#0077b6"],
      [104, -52, -52, "#00b4d8"],
      [72, -36, -36, "#90e0ef"],
      [40, -20, -20, "#caf0f8"],
    ]);
  });
});
