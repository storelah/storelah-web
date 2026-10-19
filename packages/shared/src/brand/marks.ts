/**
 * Small brand drawings both apps render as SVG from the same data (the web inline, the Expo app with react-native-svg):
 * Storelah's avatar (the wordmark's own "s", Manrope SemiBold, white on brand blue) and the verified badge (a scalloped
 * circle with a check) that follows the Storelah name on its official templates. All in a 24 × 24 view box.
 *
 * The sphere (public/brand/storelah-sphere.svg) is the wordmark's "o": its gradient turns from near black to blue at
 * the middle, which at avatar size reads as a half-black, half-blue blob, so small round marks use this avatar instead.
 */

/** Every drawing here is laid out in this view box. */
export const MARK_VIEWBOX = "0 0 24 24";

/** The "s" of public/brand/storelah-wordmark.svg, its first path (font units, the baseline at y 0, ink above it negative). */
const S_GLYPH =
  "M553 29Q356 29 232.0 -58.0Q108 -145 80 -303L294 -336Q314 -252 386.5 -203.5Q459 -155 567 -155Q665 -155 720.5 -195.0Q776 -235 776 -305Q776 -346 756.5 -371.5Q737 -397 675.0 -420.0Q613 -443 486 -477Q347 -513 265.5 -554.5Q184 -596 149.5 -651.5Q115 -707 115 -786Q115 -884 167.0 -957.0Q219 -1030 313.5 -1070.0Q408 -1110 535 -1110Q659 -1110 756.0 -1071.0Q853 -1032 913.0 -960.5Q973 -889 985 -793L771 -754Q760 -832 698.0 -877.0Q636 -922 537 -926Q442 -930 383.0 -894.5Q324 -859 324 -797Q324 -761 346.5 -736.0Q369 -711 434.0 -688.0Q499 -665 626 -633Q762 -598 842.0 -555.5Q922 -513 956.5 -454.5Q991 -396 991 -313Q991 -153 874.5 -62.0Q758 29 553 29Z";

/** The glyph's ink box in font units: x 80–991, y -1110–29. */
const S_BOX = { x: 80, y: -1110, w: 911, h: 1139 };

/** The "s" stands half the avatar's height, centred on its ink. */
const S_SCALE = 12 / S_BOX.h;
const round = (n: number) => Math.round(n * 1000) / 1000;

/** The avatar: a full circle of `COLORS.brand`, then `AVATAR_GLYPH` in white under `AVATAR_GLYPH_TRANSFORM`. */
export const AVATAR_CIRCLE = { cx: 12, cy: 12, r: 12 } as const;
export const AVATAR_GLYPH = S_GLYPH;
export const AVATAR_GLYPH_TRANSFORM = `translate(${round(12 - (S_BOX.x + S_BOX.w / 2) * S_SCALE)} ${round(
  12 - (S_BOX.y + S_BOX.h / 2) * S_SCALE,
)}) scale(${S_SCALE.toFixed(6)})`;

/**
 * The verified badge's outline: eight rounded scallops around the centre (radius 9.4 at the notches, about 11.3 at the
 * tips), sampled finely enough to stay smooth at any size it is drawn.
 */
function scallops(lobes = 8, inner = 9.4, depth = 1.9, steps = 192): string {
  const points: string[] = [];
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * 2 * Math.PI;
    const c = Math.cos((lobes / 2) * t);
    const r = inner + depth * Math.sqrt(c * c + 0.03);
    points.push(`${(12 + r * Math.sin(t)).toFixed(2)} ${(12 - r * Math.cos(t)).toFixed(2)}`);
  }
  return `M${points.join("L")}Z`;
}

/** The badge: `BADGE_PATH` filled with `COLORS.brand`, then `BADGE_CHECK` stroked white `BADGE_CHECK_WIDTH` wide, round. */
export const BADGE_PATH = scallops();
export const BADGE_CHECK = "M7.6 12.3L10.6 15.2L16.4 9.2";
export const BADGE_CHECK_WIDTH = 2.2;
