/**
 * The colours of an app's header on the web. Storelah's templates bring their own (`poc.html` `--paper`: Expenses'
 * cyan, whose white text the founder chose at 2.46:1, and To-do's vivid orange, at 3.04:1, for its large title); any other app its
 * colour's strong tone, and storelah blue when it has none or white wouldn't read on it (under 4.5:1). The tab switch's
 * track is chosen the same way: the design's white veil where its white labels read at 4.5:1, else the lightest dark
 * veil that keeps them readable (To-do's orange at 20%, Expenses' cyan at 30%), each with a slightly darker hover.
 */
import { activeTheme, contrast } from "@storelah/shared/theme/palettes";
import { COLORS } from "@storelah/shared/theme/tokens";
import type { AppColor } from "@storelah/shared/domain/enums";

const TEMPLATE_PAPER: Record<string, string> = { "personal-finance": COLORS.paperExpenses, todo: COLORS.paperTodo };
/** The words on the header. */
const WHITE = COLORS.paperInk;
/** The dark veil's colour: a pure black, as a shadow is, so the veil only darkens the paper. */
const BLACK = "#000000";
/** What small white text needs (WCAG AA). */
const READS = 4.5;

export function headerPaper(app: { templateSlug: string | null; color: AppColor | null; themed: boolean }): string {
  const own = app.templateSlug ? TEMPLATE_PAPER[app.templateSlug] : undefined;
  if (own) return own;
  const accent = activeTheme(app)?.accent;
  return accent && contrast(WHITE, accent) >= READS ? accent : COLORS.brand;
}

/** `veil` (#rrggbb) at `alpha` over `base` (#rrggbb), as the solid colour it paints. */
export function over(base: string, veil: string, alpha: number): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) => Math.round(channel(veil, i) * alpha + channel(base, i) * (1 - alpha)))
    .map((c) => c.toString(16).padStart(2, "0"))
    .join("")}`;
}

/** The switch's track on `paper` and an unpicked tab's hover, both solid, white labels on each reading at 4.5:1. */
export function headerTrack(paper: string): { track: string; hover: string } {
  const light = over(paper, WHITE, 0.22);
  const track = contrast(WHITE, light) >= READS ? light : darkVeil(paper);
  // The hover darkens, so it reads at least as well as the track it's on.
  return { track, hover: over(track, BLACK, 0.1) };
}

/** `paper` under the lightest black veil, from 20% in steps of 2%, on which white labels read at 4.5:1. */
function darkVeil(paper: string): string {
  for (let pct = 20; pct < 60; pct += 2) {
    const track = over(paper, BLACK, pct / 100);
    if (contrast(WHITE, track) >= READS) return track;
  }
  return over(paper, BLACK, 0.6);
}
