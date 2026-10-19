/**
 * The storelah brand: the wordmark (Manrope SemiBold, the "o" drawn as the blue glass sphere) and the sphere on its own
 * for tight spots. Both are outlined SVGs in public/brand, so they render the same without the font. Served as images
 * (not inlined) so two copies on one page never clash over gradient ids. Spec: video/branding/storelah-wordmark.md.
 */
import Image from "next/image";
import {
  AVATAR_CIRCLE,
  AVATAR_GLYPH,
  AVATAR_GLYPH_TRANSFORM,
  BADGE_CHECK,
  BADGE_CHECK_WIDTH,
  BADGE_PATH,
  MARK_VIEWBOX,
} from "@storelah/shared/brand/marks";
import { cx } from "@/components/ui";

/** Wordmark ink is 7908 × 1561 font units (about 5.07 : 1). Size it by height; the width follows. */
const WORDMARK_RATIO = 7908 / 1561;

/** `priority`: preload it; only for the one wordmark at the top of a page. */
export function Wordmark({ height = 18, className, priority = false }: { height?: number; className?: string; priority?: boolean }) {
  return (
    <Image
      src="/brand/storelah-wordmark.svg"
      alt="storelah"
      width={Math.round(height * WORDMARK_RATIO)}
      height={height}
      priority={priority}
      className={cx("block shrink-0 select-none", className)}
      draggable={false}
    />
  );
}

export function BrandMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <Image
      src="/brand/storelah-sphere.svg"
      alt=""
      width={size}
      height={size}
      priority
      className={cx("block shrink-0 select-none", className)}
      draggable={false}
    />
  );
}

/**
 * Storelah's avatar: the wordmark's "s" in white on brand blue, a clean circle at any size. Shapes from
 * @storelah/shared/brand/marks, the same the Expo app draws. Decorative: the name beside it says who it is.
 */
export function StorelahAvatar({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox={MARK_VIEWBOX} width={size} height={size} aria-hidden className={cx("block shrink-0", className)}>
      <circle {...AVATAR_CIRCLE} fill="var(--color-brand)" />
      <path d={AVATAR_GLYPH} transform={AVATAR_GLYPH_TRANSFORM} fill="white" />
    </svg>
  );
}

/** The verified badge that follows Storelah's name on its official templates: a blue scalloped circle with a white check. */
export function VerifiedBadge({ size = 14, label, className }: { size?: number; label: string; className?: string }) {
  return (
    <svg viewBox={MARK_VIEWBOX} width={size} height={size} role="img" aria-label={label} className={cx("block shrink-0", className)}>
      <title>{label}</title>
      <path d={BADGE_PATH} fill="var(--color-brand)" />
      <path d={BADGE_CHECK} fill="none" stroke="#fff" strokeWidth={BADGE_CHECK_WIDTH} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
