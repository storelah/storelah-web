// The primitives on the dark band (DarkInkProvider: Settings, Notifications) and on the page: the band gets its own
// ground, card grey and inks; the page keeps exactly its light look.
import { contrast } from "@storelah/shared/theme/palettes";
import { act, render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { StyleSheet } from "react-native";

import { FieldValueInput, type Column } from "@/features/capture/held/EntryFields";
import { setAppearance } from "@/ui/appearance";
import { Wordmark, WORDMARK_SVG_DARK } from "@/ui/BrandMarks";
import { Button } from "@/ui/Button";
import { GlassSurface, LIQUID_GLASS } from "@/ui/GlassSurface";
import { Card } from "@/ui/Card";
import { ListRow, ListSection } from "@/ui/ListRow";
import { Screen } from "@/ui/Screen";
import {
  CARD_SHADOW,
  COLORS,
  DARK_INK,
  DarkInkProvider,
  HOME,
  MIN_GRAPHIC_CONTRAST,
  THEME,
  ThemeInkProvider,
  accentShows,
  cardLook,
  useAppTheme,
} from "@/ui/tokens";

// EntryFields' place input reaches the API client (Use current location); the auth client behind it is ESM-only.
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "") } }));

const style = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style);
const dark = (el: ReactElement) => render(<DarkInkProvider>{el}</DarkInkProvider>);
const noop = () => {};

describe("Card", () => {
  it("keeps the page's white card with its shadow", () => {
    render(<Card testID="card" />);
    expect(style("card")).toMatchObject({
      backgroundColor: COLORS.bg,
      borderColor: COLORS.line,
      boxShadow: CARD_SHADOW,
    });
  });

  it("is the band's card grey on the dark ground, with the band's hairline and no shadow", () => {
    dark(<Card testID="card" />);
    expect(style("card")).toMatchObject({ backgroundColor: HOME.card, borderColor: HOME.hairline });
    expect(style("card").boxShadow).toBeUndefined();
  });

  it("sets the well inside a dark card a step above the card", () => {
    const look = cardLook(DARK_INK);
    expect(look.inset).toBe(HOME.raised);
    expect(contrast(look.inset, HOME.band)).toBeGreaterThan(contrast(look.fill, HOME.band));
  });
});

describe("Screen", () => {
  it("draws on white with the default indicator on the page", () => {
    render(<Screen testID="screen" />);
    expect(style("screen").backgroundColor).toBe(COLORS.bg);
    expect(screen.getByTestId("screen").props.indicatorStyle).toBe("default");
  });

  it("draws on the band with a white indicator on the dark ground", () => {
    dark(<Screen testID="screen" />);
    expect(style("screen").backgroundColor).toBe(HOME.band);
    expect(screen.getByTestId("screen").props.indicatorStyle).toBe("white");
  });

  it("takes the ink's ground when it lays out its own list too", () => {
    dark(<Screen scroll={false} />);
    const grounds = screen.UNSAFE_root.findAll(
      (n) => typeof n.type === "string" && StyleSheet.flatten(n.props.style)?.backgroundColor === HOME.band,
    );
    expect(grounds).toHaveLength(1);
  });
});

describe("ListRow", () => {
  const rows = (
    <ListSection>
      <ListRow title="Chats" onPress={noop} />
      <ListRow title="Sign Out" busy onPress={noop} testID="busy" />
    </ListSection>
  );
  const hairlines = (color: string) =>
    screen.UNSAFE_root.findAll(
      (n) => typeof n.type === "string" && StyleSheet.flatten(n.props.style)?.backgroundColor === color,
    );

  it("parts rows with the page's line on the page", () => {
    render(rows);
    expect(hairlines(COLORS.line).length).toBeGreaterThan(0);
  });

  it("parts rows with the band's hairline, and spins in its ink2, on the dark ground", () => {
    dark(rows);
    expect(hairlines(DARK_INK.line).length).toBeGreaterThan(0);
    expect(hairlines(COLORS.line)).toHaveLength(0);
    expect(screen.getByTestId("busy-busy").props.color).toBe(DARK_INK.ink2);
  });
});

describe("Button", () => {
  const buttons = (
    <>
      <Button label="Go" onPress={noop} testID="primary" />
      <Button label="Maybe" variant="secondary" onPress={noop} testID="secondary" />
      <Button label="Delete" variant="destructive" onPress={noop} testID="destructive" />
      <Button label="Off" disabled onPress={noop} testID="disabled" />
    </>
  );

  it("keeps the page's look on the page", () => {
    render(buttons);
    expect(style("primary").backgroundColor).toBe(COLORS.accent);
    expect(style("secondary")).toMatchObject({ backgroundColor: COLORS.bg, borderColor: COLORS.lineStrong });
    expect(style("disabled").backgroundColor).toBe(COLORS.surface2);
  });

  it("turns the near-black primary white on the band, so it does not vanish", () => {
    dark(buttons);
    expect(style("primary")).toMatchObject({ backgroundColor: DARK_INK.ink, borderColor: DARK_INK.ink });
    expect(screen.getByText("Go")).toHaveStyle({ color: DARK_INK.bg });
    expect(style("secondary")).toMatchObject({ backgroundColor: HOME.band, borderColor: DARK_INK.lineStrong });
    expect(screen.getByText("Maybe")).toHaveStyle({ color: DARK_INK.ink });
    expect(style("disabled").backgroundColor).toBe(DARK_INK.surface2);
  });

  it("keeps the destructive red, which shows on the band and holds white text at 4.5:1", () => {
    dark(buttons);
    expect(style("destructive").backgroundColor).toBe(COLORS.bad);
    expect(contrast(COLORS.bad, HOME.band)).toBeGreaterThanOrEqual(MIN_GRAPHIC_CONTRAST);
    expect(contrast(COLORS.accentInk, COLORS.bad)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("in each scheme (Settings › Appearance)", () => {
  afterEach(() => act(() => setAppearance("system")));
  const page = (el: ReactElement) => render(<ThemeInkProvider>{el}</ThemeInkProvider>);

  it.each(["light", "dark"] as const)("draws the buttons on the %s page", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    page(
      <>
        <Button label="Go" onPress={noop} testID="primary" />
        <Button label="Maybe" variant="secondary" onPress={noop} testID="secondary" />
        <Button label="Delete" variant="destructive" onPress={noop} testID="destructive" />
      </>,
    );
    expect(style("secondary")).toMatchObject({ backgroundColor: t.ink.bg, borderColor: t.ink.lineStrong });
    expect(style("destructive")).toMatchObject({ backgroundColor: t.ink.bad, borderColor: t.ink.bad });
    // White words on light mode's red; the page's colour on dark mode's lighter red (board `.al-b.bad`).
    const words = screen.getByText("Delete");
    expect(words).toHaveStyle({ color: t.dark ? t.ink.bg : COLORS.accentInk });
    expect(contrast(t.dark ? t.ink.bg : COLORS.accentInk, t.ink.bad)).toBeGreaterThanOrEqual(4.5);
    // The near-black primary would vanish on the dark page: it takes the ink there.
    expect(contrast(style("primary").backgroundColor as string, t.ink.bg)).toBeGreaterThanOrEqual(MIN_GRAPHIC_CONTRAST);
  });

  it.each(["light", "dark"] as const)("draws the glass in the %s scheme", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    // Jest's expo-glass-effect stands in for Liquid Glass: the glass takes the scheme and a faint wash of its ink.
    expect(LIQUID_GLASS).toBe(true);
    page(
      <>
        <GlassSurface testID="pill" />
        <GlassSurface selected testID="selected" />
        <GlassSurface dark testID="band" />
      </>,
    );
    expect(screen.getByTestId("pill").props).toMatchObject({ colorScheme: scheme });
    expect(screen.getByTestId("selected").props).toMatchObject({ colorScheme: scheme, tintColor: `${t.ink.ink}0f` });
    expect(screen.getByTestId("band").props).toMatchObject({ colorScheme: "dark" });
  });

  it.each(["light", "dark"] as const)("draws the wordmark's letters for the %s page", (scheme) => {
    act(() => setAppearance(scheme));
    const { UNSAFE_getByProps } = page(<Wordmark testID="wordmark" />);
    const { xml } = UNSAFE_getByProps({ width: 18 * (790.8 / 156.1) }).props as { xml: string };
    expect(xml.includes('fill="#FCFAF6"')).toBe(scheme === "dark");
    expect(xml.includes('fill="#0A0A0A"')).toBe(scheme === "light");
    if (scheme === "dark") expect(xml).toBe(WORDMARK_SVG_DARK);
  });
});

describe("accentShows", () => {
  it("says the default accent shows on the page but not on the band or its card", () => {
    let theme = null as unknown as ReturnType<typeof useAppTheme>;
    function Probe() {
      theme = useAppTheme();
      return null;
    }
    render(<Probe />);
    expect(accentShows(theme, COLORS.bg)).toBe(true);
    expect(accentShows(theme, HOME.band)).toBe(false);
    expect(accentShows(theme, HOME.card)).toBe(false);
  });
});

// An entry's detail (Notifications) draws the held "missing" picker on the dark ground: its choice chips, typed values
// and quick fills take the band's inks, with each label and its chip from the same ink, so none reads white on white.
describe("Held entry inputs", () => {
  const category: Column = {
    key: "category",
    label: "Category",
    type: "select",
    options: {
      choices: [
        { value: "food", label: "Food" },
        { value: "transport", label: "Transport" },
      ],
    },
  };
  const paidOn: Column = { key: "paid_on", label: "Paid on", type: "date", options: {} };
  const inputs = (
    <>
      <FieldValueInput field={category} value="transport" onChange={noop} testID="cat" />
      <FieldValueInput field={paidOn} value="2026-10-05" onChange={noop} testID="paid" />
    </>
  );
  const label = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style).color as string;

  it("keeps the page's white chips, grey well and accent quick fill on the page", () => {
    render(inputs);
    expect(style("cat-food")).toMatchObject({ backgroundColor: COLORS.bg, borderColor: COLORS.lineStrong });
    expect(label("Food")).toBe(COLORS.ink);
    expect(style("cat-transport").backgroundColor).toBe(COLORS.accent);
    expect(label("Transport")).toBe(COLORS.accentInk);
    expect(style("paid-input")).toMatchObject({ backgroundColor: COLORS.surface, color: COLORS.ink });
    expect(screen.getByTestId("paid-input").props.keyboardAppearance).toBe("default");
    expect(label("Today")).toBe(COLORS.accent);
  });

  it("draws every chip, the typed value and its quick fill readable on the dark ground", () => {
    dark(inputs);
    const food = style("cat-food");
    expect(food).toMatchObject({ backgroundColor: DARK_INK.bg, borderColor: DARK_INK.lineStrong });
    expect(contrast(label("Food"), food.backgroundColor as string)).toBeGreaterThanOrEqual(4.5);
    const picked = style("cat-transport");
    expect(picked.backgroundColor).toBe(DARK_INK.ink);
    expect(contrast(label("Transport"), picked.backgroundColor as string)).toBeGreaterThanOrEqual(4.5);
    const typed = style("paid-input");
    expect(typed).toMatchObject({ backgroundColor: DARK_INK.surface2, color: DARK_INK.ink });
    expect(screen.getByTestId("paid-input").props.keyboardAppearance).toBe("dark");
    // HOME.card is the entry detail's ground in light (DARK_SHEET.light, features/logs/Detail.tsx).
    expect(contrast(label("Today"), HOME.card)).toBeGreaterThanOrEqual(4.5);
  });
});
