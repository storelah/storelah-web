/**
 * The storelah brand: the wordmark (Manrope SemiBold, the "o" drawn as the blue glass sphere) and the sphere on its own
 * for tight spots. Both are outlined SVGs in public/brand, so they render the same without the font. Served as images
 * (not inlined) so two copies on one page never clash over gradient ids. Spec: video/branding/storelah-wordmark.md.
 */
import Image from "next/image";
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
