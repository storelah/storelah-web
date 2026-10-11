/**
 * Colour cards: a component card filled with a strong colour, everything inside drawn in white. Used by a display
 * component whose config says `card: "color"` (src/lib/registry/card.ts), filled with the app palette's strong tone,
 * and by a block view's hero look (CustomComponent), filled with the colour its spec names.
 *
 * The card re-declares the page tokens inside its own box (`onColorTokens`): white ink, translucent white surfaces
 * and lines, white as the data colour, the fill as the background and as the ink on white, and light tints for the
 * status colours. So every token-drawn piece (text, chips, tracks, rings, heat cells, calendar chips) reads correctly
 * without knowing it is on colour. Canvas charts cannot read tokens: they take `onColor` and use echarts-base's
 * on-colour scheme (chartInk(true), seriesColors(colors, true), heatShades(base, true)) and ON_COLOR_STATUS.
 *
 * No hooks and no directive: server and client components alike.
 */
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { Card, cx } from "@/components/ui";
import type { CardLook } from "@/lib/registry/card";
import { DEFAULT_DATA_THEME } from "@/lib/themes";
import { ON_COLOR_SHADE_ALPHA, SHADE_MIX } from "./echarts-base";

/**
 * Status colours on a colour card: near-white tints with a hue, so a chip or a line over a limit still reads as
 * good, behind or bad, and stays legible (4.5:1 or better on every palette's strong tone).
 */
export const ON_COLOR_STATUS = { ok: "#dcfce7", warn: "#fef3c7", bad: "#ffe4e6" } as const;

/**
 * The page tokens re-declared for a box filled with `fill`. Ink strengths are chosen so small text clears 4.5:1 (ink,
 * ink-2) or 3:1 (ink-3, captions) on the lightest strong tone of APP_THEMES and the default blue.
 */
export function onColorTokens(fill: string): CSSProperties {
  return {
    background: fill,
    "--color-bg": fill,
    "--color-ink": "#ffffff",
    "--color-ink-2": "rgb(255 255 255 / 0.9)",
    "--color-ink-3": "rgb(255 255 255 / 0.76)",
    "--color-surface": "rgb(255 255 255 / 0.12)",
    "--color-surface-2": "rgb(255 255 255 / 0.2)",
    "--color-line": "rgb(255 255 255 / 0.22)",
    "--color-line-strong": "rgb(255 255 255 / 0.32)",
    "--color-accent": "#ffffff",
    "--color-accent-ink": fill,
    "--color-data": "#ffffff",
    "--color-data-ink": fill,
    "--color-ok": ON_COLOR_STATUS.ok,
    "--color-warn": ON_COLOR_STATUS.warn,
    "--color-bad": ON_COLOR_STATUS.bad,
    // Heat cells (heat-scale.ts heatStyle): white at ON_COLOR_SHADE_ALPHA, white text on the soft shades, the fill on the bright ones.
    ...Object.fromEntries(
      SHADE_MIX.flatMap((mix, i) => [
        [`--heat-${mix}`, `rgb(255 255 255 / ${ON_COLOR_SHADE_ALPHA[i]})`],
        [`--heat-ink-${mix}`, ON_COLOR_SHADE_ALPHA[i] >= 0.7 ? fill : "#ffffff"],
      ]),
    ),
  } as CSSProperties;
}

/**
 * The fill of a display component's card: the app palette's strong tone (the first series colour, which is the
 * palette's accent; Renderer passes activeTheme(app)?.chart), or the default data blue for an uncoloured app.
 * Undefined for a plain card.
 */
export function cardFill(card: CardLook | undefined, colors?: string[]): string | undefined {
  return card === "color" ? (colors?.[0] ?? DEFAULT_DATA_THEME.accent) : undefined;
}

/** The class and style that turn a `surface` box into a colour card; nothing for a plain one. */
export function colorCardProps(fill: string | undefined): { className?: string; style?: CSSProperties } {
  return fill ? { className: "border-transparent text-ink", style: onColorTokens(fill) } : {};
}

/** A component card: the plain Card, or with `fill`, a colour card. */
export function ColorCard({ fill, className, style, ...props }: ComponentProps<"div"> & { fill?: string }) {
  const color = colorCardProps(fill);
  return <Card className={cx(className, color.className)} style={{ ...color.style, ...style }} {...props} />;
}

/**
 * A graph on colour sits on a glass well (design-system.md, "Charts"): a white tint of the fill with a hairline edge
 * and a light blur, so it takes on whatever colour the card has and is still marked off from the rest of it.
 * Without `on`, the graph as it is.
 */
export function GlassWell({ on, children, className }: { on?: boolean; children: ReactNode; className?: string }) {
  if (!on) return <>{children}</>;
  return (
    <div
      className={cx("rounded-[var(--radius-md)] border border-white/20 bg-white/[0.12] p-4 backdrop-blur-md", className)}
      style={{ boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.12)" }}
    >
      {children}
    </div>
  );
}
