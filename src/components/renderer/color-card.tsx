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
import { onColorTokens as tokensFor } from "@storelah/shared/render/color-card";

// The pure half (status tints, the re-declared tokens, the fill a config asks for) lives in the shared package.
export { cardFill, ON_COLOR_STATUS } from "@storelah/shared/render/color-card";

/** The page tokens re-declared for a box filled with `fill`, as a style (see the shared onColorTokens). */
export const onColorTokens = (fill: string): CSSProperties => tokensFor(fill) as CSSProperties;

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
