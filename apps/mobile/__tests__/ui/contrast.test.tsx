// T48 accessibility pass: text contrast (4.5:1), Increase Contrast and Bold Text (04-DESIGN-SYSTEM.md › Accessibility).
import { contrast, resolveThemeTokens } from "@storelah/shared/theme/palettes";
import { act, render, renderHook, screen } from "@testing-library/react-native";
import { AccessibilityInfo, StyleSheet } from "react-native";

import { useReduceTransparency } from "../../src/features/shell/useReduceTransparency";
import { resetDisplayPrefsForTests } from "../../src/ui/display-prefs";
import { Text } from "../../src/ui/Text";
import {
  COLORS,
  FONTS,
  MIN_TEXT_CONTRAST,
  OnColorProvider,
  PLACEHOLDER,
  readableText,
  textColor,
  textOn,
  toneColor,
  useInk,
  type Tone,
} from "../../src/ui/tokens";

const THEME = resolveThemeTokens(null);
const GROUNDS = [COLORS.bg, COLORS.surface, COLORS.surface2];
const PAGE_TONES: Tone[] = ["ink", "ink2", "ink3", "ok", "warn", "bad", "data", "accent"];

const mocked = AccessibilityInfo as jest.Mocked<typeof AccessibilityInfo>;
type Handler = (on: boolean) => void;

function colorOf(text: string): string | undefined {
  return (StyleSheet.flatten(screen.getByText(text).props.style) as { color?: string }).color;
}
function familyOf(text: string): string | undefined {
  return (StyleSheet.flatten(screen.getByText(text).props.style) as { fontFamily?: string }).fontFamily;
}

afterEach(() => {
  resetDisplayPrefsForTests();
  mocked.addEventListener.mockImplementation(() => ({ remove: jest.fn() }) as never);
});

describe("text contrast", () => {
  it.each(PAGE_TONES)("holds %s text to 4.5:1 on every page ground", (tone) => {
    const color = textColor(tone, THEME);
    for (const ground of GROUNDS) expect(contrast(color, ground)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it("holds input placeholder text to 4.5:1 on every ground", () => {
    for (const ground of GROUNDS) expect(contrast(PLACEHOLDER, ground)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it("leaves tones that already pass alone, and deepens the quiet ones within their hue", () => {
    expect(textColor("ink", THEME)).toBe(COLORS.ink);
    expect(textColor("ink2", THEME)).toBe(COLORS.ink2);
    // ink3 reads 3.4:1 on white as the token; as text it is the nearest deeper grey that passes.
    expect(contrast(COLORS.ink3, COLORS.bg)).toBeLessThan(MIN_TEXT_CONTRAST);
    expect(textColor("ink3", THEME)).not.toBe(COLORS.ink3);
    // The hierarchy survives: quiet text is still lighter than secondary text.
    expect(contrast(textColor("ink3", THEME), COLORS.bg)).toBeLessThan(contrast(COLORS.ink2, COLORS.bg));
    const page = renderHook(() => useInk()).result.current;
    expect(textOn(COLORS.ink3, page)).toBe(readableText(COLORS.ink3));
    // Any other ink set (a colour card's re-declared one) is left as it was chosen.
    expect(textOn(COLORS.ink3, { ...page })).toBe(COLORS.ink3);
  });

  it("does not touch inks drawn on a strong fill or anything that is not #rrggbb", () => {
    expect(textColor("accentInk", THEME)).toBe(THEME.accentInk);
    expect(textColor("onStrong", THEME)).toBe(toneColor("onStrong", THEME));
    expect(readableText("rgba(255, 255, 255, 0.7)")).toBe("rgba(255, 255, 255, 0.7)");
  });

  it("keeps a colour card's re-declared inks as the card chose them", () => {
    render(
      <OnColorProvider fill="#2563eb">
        <Text tone="ink3">on colour</Text>
      </OnColorProvider>,
    );
    expect(colorOf("on colour")).not.toBe(readableText(COLORS.ink3));
    expect(colorOf("on colour")).not.toBe(COLORS.ink3);
  });

  it("renders a caption in ink3 with the readable shade", () => {
    render(
      <Text variant="caption" tone="ink3">
        quiet
      </Text>,
    );
    expect(colorOf("quiet")).toBe(readableText(COLORS.ink3));
  });
});

describe("display settings", () => {
  function captureHandlers() {
    const handlers = new Map<string, Handler>();
    mocked.addEventListener.mockImplementation(((event: string, handler: Handler) => {
      handlers.set(event, handler);
      return { remove: jest.fn() };
    }) as never);
    return handlers;
  }

  it("steps quiet text up one tone under Increase Contrast, live", async () => {
    const handlers = captureHandlers();
    render(
      <>
        <Text tone="ink3">three</Text>
        <Text tone="ink2">two</Text>
      </>,
    );
    await act(async () => {});
    expect(colorOf("three")).toBe(readableText(COLORS.ink3));

    act(() => handlers.get("darkerSystemColorsChanged")?.(true));
    expect(colorOf("three")).toBe(COLORS.ink2);
    expect(colorOf("two")).toBe(COLORS.ink);

    act(() => handlers.get("darkerSystemColorsChanged")?.(false));
    expect(colorOf("two")).toBe(COLORS.ink2);
  });

  it("reads the setting on first render", async () => {
    mocked.isDarkerSystemColorsEnabled.mockResolvedValueOnce(true);
    render(<Text tone="ink2">read</Text>);
    await act(async () => {});
    expect(colorOf("read")).toBe(COLORS.ink);
  });

  it("steps Geist up one weight under Bold Text and leaves the system face to the system", async () => {
    const handlers = captureHandlers();
    render(
      <>
        <Text variant="body">regular</Text>
        <Text variant="label">medium</Text>
        <Text variant="headline">semibold</Text>
        <Text variant="mono">mono</Text>
        <Text variant="label" system>
          system
        </Text>
      </>,
    );
    await act(async () => {});
    expect(familyOf("regular")).toBe(FONTS.regular);

    act(() => handlers.get("boldTextChanged")?.(true));
    expect(familyOf("regular")).toBe(FONTS.medium);
    expect(familyOf("medium")).toBe(FONTS.semibold);
    expect(familyOf("semibold")).toBe(FONTS.bold);
    expect(familyOf("mono")).toBe(FONTS.monoMedium);
    expect(familyOf("system")).toBeUndefined();
  });

  it("shares one native subscription per setting across every Text", async () => {
    captureHandlers();
    mocked.addEventListener.mockClear();
    render(
      <>
        {["a", "b", "c", "d"].map((t) => (
          <Text key={t}>{t}</Text>
        ))}
      </>,
    );
    await act(async () => {});
    const events: string[] = mocked.addEventListener.mock.calls.map(([event]) => String(event));
    expect(events.filter((e) => e === "darkerSystemColorsChanged")).toHaveLength(1);
    expect(events.filter((e) => e === "boldTextChanged")).toHaveLength(1);
    expect(events.filter((e) => e === "reduceTransparencyChanged")).toHaveLength(1);
  });

  it("serves Reduce Transparency from the same store, live", async () => {
    const handlers = captureHandlers();
    mocked.isReduceTransparencyEnabled.mockResolvedValueOnce(true);
    const { result } = renderHook(() => useReduceTransparency());
    await act(async () => {});
    expect(result.current).toBe(true);
    act(() => handlers.get("reduceTransparencyChanged")?.(false));
    expect(result.current).toBe(false);
  });
});
