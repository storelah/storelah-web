// The dark-mode infrastructure (board v103's dark :root): the dark page's neutrals and every themed constant, read
// through useTheme(); the root's neutrals, navigation theme, status bar and root view colour (ThemeRoot); the
// primitives' own "is this dark" (onDark, cardLook, textColor) counting the dark page; and every text pair reading at
// 4.5:1 in both schemes.
import { act, render, screen } from "@testing-library/react-native";
import * as SystemUI from "expo-system-ui";
import { Text as RNText } from "react-native";

import { contrast, resolveThemeTokens } from "@storelah/shared/theme/palettes";

import { setAppearance } from "@/ui/appearance";
import { Text } from "@/ui/Text";
import { navigationTheme, ThemeRoot } from "@/ui/ThemeRoot";
import {
  cardLook,
  COLORS,
  controlInk,
  MIN_TEXT_CONTRAST,
  onDark,
  PAGE_DARK_INK,
  textColor,
  THEME,
  useInk,
} from "@/ui/tokens";

jest.mock("expo-status-bar", () => {
  const { Text: MockText } = jest.requireActual<typeof import("react-native")>("react-native");
  return { StatusBar: ({ style }: { style?: string }) => <MockText>{`status:${style}`}</MockText> };
});
jest.mock("expo-system-ui", () => ({ setBackgroundColorAsync: jest.fn(async () => {}) }));

afterEach(() => act(() => setAppearance("system")));

function InkProbe() {
  const ink = useInk();
  return <RNText testID="probe">{ink.bg}</RNText>;
}

describe("ThemeRoot", () => {
  it("hands the page's neutrals, the status bar and the root colour the scheme, and redraws on a change", () => {
    render(
      <ThemeRoot>
        <InkProbe />
        <Text testID="words" variant="meta">
          Meta
        </Text>
      </ThemeRoot>,
    );
    expect(screen.getByTestId("probe")).toHaveTextContent(COLORS.bg);
    expect(screen.getByText("status:dark")).toBeOnTheScreen();
    expect(SystemUI.setBackgroundColorAsync).toHaveBeenLastCalledWith(COLORS.bg);

    act(() => setAppearance("dark"));
    expect(screen.getByTestId("probe")).toHaveTextContent(PAGE_DARK_INK.bg);
    expect(screen.getByText("status:light")).toBeOnTheScreen();
    expect(SystemUI.setBackgroundColorAsync).toHaveBeenLastCalledWith(PAGE_DARK_INK.bg);
    expect(screen.getByTestId("words")).toHaveStyle({ color: THEME.dark.secondaryText });
  });

  it("gives the navigation theme the page, so a standard-title header is never a light card on the dark page", () => {
    expect(navigationTheme(THEME.dark)).toMatchObject({
      dark: true,
      colors: { background: "#121214", card: "#121214", text: "#f4f4f5", border: "#2c2c31", primary: "#6b97ff" },
    });
    expect(navigationTheme(THEME.light)).toMatchObject({
      dark: false,
      colors: { background: COLORS.bg, card: COLORS.bg, text: COLORS.ink, border: COLORS.line },
    });
  });
});

describe("the primitives on the dark page", () => {
  const theme = resolveThemeTokens(null);

  it("count it as dark: controls, the keyboard and the scroll indicator take their dark look", () => {
    expect(onDark(PAGE_DARK_INK)).toBe(true);
    expect(controlInk(PAGE_DARK_INK)).toBe(PAGE_DARK_INK);
  });

  it("draw a card on the board's raised surface with its hairline and no shadow", () => {
    expect(cardLook(PAGE_DARK_INK)).toEqual({
      fill: PAGE_DARK_INK.surface,
      line: PAGE_DARK_INK.line,
      shadow: undefined,
      inset: PAGE_DARK_INK.surface2,
    });
  });

  it("write secondary words in the board's --ink-3, and the rest in their own neutrals", () => {
    expect(textColor("ink3", theme, PAGE_DARK_INK)).toBe("#93939c");
    expect(textColor("ink2", theme, PAGE_DARK_INK)).toBe(PAGE_DARK_INK.ink2);
    expect(textColor("ink3", theme, PAGE_DARK_INK, true)).toBe(PAGE_DARK_INK.ink2);
  });
});

describe("contrast in both schemes", () => {
  it.each(["light", "dark"] as const)("every word colour reads at 4.5:1 on the page and its grey (%s)", (scheme) => {
    const t = THEME[scheme];
    const words = { ink: t.ink.ink, ink2: t.ink.ink2, secondary: t.secondaryText, placeholder: t.placeholder };
    const dark = scheme === "dark" ? { brandInk: t.brandInk, over: t.over } : {};
    for (const ground of [t.ink.bg, t.ink.surface]) {
      for (const [name, colour] of Object.entries({ ...words, ...dark })) {
        expect([name, ground, contrast(colour, ground) >= MIN_TEXT_CONTRAST]).toEqual([name, ground, true]);
      }
    }
  });
});
