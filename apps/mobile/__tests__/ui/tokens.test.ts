import { APP_THEMES, resolveThemeTokens } from "@storelah/shared/theme/palettes";
import * as shared from "@storelah/shared/theme/tokens";
import { act, renderHook } from "@testing-library/react-native";
import { createElement, type ReactNode } from "react";

import {
  AppThemeProvider,
  COLORS,
  HOME,
  MOTION,
  ON_STRONG,
  RADII,
  SPACE,
  TYPE,
  toneColor,
  useAppTheme,
} from "../../src/ui/tokens";

describe("ui tokens", () => {
  it("re-exports the shared tokens unchanged", () => {
    expect(COLORS).toBe(shared.COLORS);
    expect(RADII).toBe(shared.RADII);
    expect(MOTION).toBe(shared.MOTION);
    expect(COLORS).toEqual(shared.COLORS);
  });

  it("derives the on-strong ink from the shared tokens instead of holding its own literal", () => {
    expect(ON_STRONG).toBe(shared.COLORS.accentInk);
    expect(toneColor("onStrong", resolveThemeTokens(null))).toBe(shared.COLORS.accentInk);
  });

  it("fades the band's own black at the bottom scroll edge, from clear to solid", () => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(HOME.band.slice(i, i + 2), 16));
    const stops = [...HOME.edge.matchAll(/rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/g)];
    expect(stops.length).toBeGreaterThan(2);
    for (const [, sr, sg, sb] of stops) expect([Number(sr), Number(sg), Number(sb)]).toEqual([r, g, b]);
    const alphas = stops.map((s) => Number(s[4]));
    expect(alphas[0]).toBe(0);
    expect(alphas).toEqual([...alphas].sort((x, y) => x - y));
    expect(HOME.edge.endsWith(`${HOME.band} 100%)`)).toBe(true);
  });

  it("keeps the spacing and type scales of the design system", () => {
    expect(Object.values(SPACE)).toEqual([4, 8, 16, 24, 32]);
    expect(Object.values(TYPE)).toEqual([11, 12, 14, 16, 24, 30]);
  });

  it("useAppTheme gives the defaults, and a palette inside AppThemeProvider", () => {
    expect(renderHook(() => useAppTheme()).result.current).toEqual(resolveThemeTokens(null));

    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(AppThemeProvider, { theme: APP_THEMES.green, children });
    const { result } = renderHook(() => useAppTheme(), { wrapper });
    act(() => {});
    expect(result.current).toEqual(resolveThemeTokens(APP_THEMES.green));
    expect(result.current.accent).toBe(APP_THEMES.green.accent);
  });
});
