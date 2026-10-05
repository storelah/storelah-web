/**
 * An app's home-screen icon: a 3D render from 3dicons (public/app-icons, built by scripts/build-app-icons.ts).
 * The keys live in src/lib/app-icons.ts.
 */
import type { ReactNode } from "react";
import type { AppIconKey, IconColorKey } from "@/lib/app-icons";
import { cx } from "@/components/ui";

/**
 * `size` in px. The 3D object on its own, with transparent surroundings; the tile around it is drawn by the caller
 * (AppTile). Each icon is a separate file, so the browser loads only those on screen.
 * `color` is accepted for older callers and ignored: the icon carries its own colours.
 */
/** `size` in px, or any CSS length (e.g. container units) for an icon that scales with its card. */
export function AppIcon({ icon, size = 60, className }: { icon: AppIconKey; color?: IconColorKey; size?: number | string; className?: string }) {
  const px = typeof size === "number" ? size : undefined;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a static image from /public, at a fixed size: nothing for next/image to optimise.
    <img src={`/app-icons/${icon}.webp`} alt="" aria-hidden width={px} height={px} draggable={false} decoding="async" className={cx("shrink-0 select-none", className)} style={{ width: size, height: size }} />
  );
}

/**
 * An app icon on its own square tile, as 3dicons presents its icons: a borderless white card with soft
 * corners, the 3D object centred with room around it, and the label centred under it inside the card. The tile
 * fills its grid cell; everything is sized from the tile (container units), matching 3dicons' proportions at any width:
 * the object about 60% of the tile (the renders carry ~15% transparent margin, hence a 70% image), the label about 7%.
 */
export function AppTile({ icon, label, selected, className }: { icon: AppIconKey; label?: ReactNode; selected?: boolean; className?: string }) {
  return (
    <span
      className={cx(
        "@container flex aspect-square flex-col items-center justify-center gap-[6%] rounded-[clamp(8px,11%,28px)] bg-bg px-[8%] pt-[4%] transition",
        // No border: the object and label stand on the page. Only the picker's chosen tile is outlined.
        selected && "ring-2 ring-ink",
        className,
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a static image from /public: nothing for next/image to optimise. */}
      <img src={`/app-icons/${icon}.webp`} alt="" aria-hidden draggable={false} decoding="async" className={cx("aspect-square select-none", label != null ? "w-[70cqw]" : "w-[76cqw]")} />
      {label != null && <span className="w-full truncate text-center text-[clamp(11px,7.2cqw,17px)] font-medium leading-tight text-ink">{label}</span>}
    </span>
  );
}
