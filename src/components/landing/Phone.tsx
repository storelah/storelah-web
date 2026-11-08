/**
 * A current iPhone (16/17 Pro proportions), drawn in CSS so it stays crisp at any size: a thin brushed-titanium rim with
 * a highlight and shadow, a very thin black screen border, rounded corners matched to the display, the Dynamic Island,
 * and slim metal buttons on the sides. The screen is 390 × 844 (the app's own phone size), so a capture fits exactly.
 * `src` shows a capture; `children` draw on top of it (or alone, as a live screen). Every size is in container units of
 * the phone's width, so it is the same drawing at 240 px or 400 px.
 * `bare`: the screen is the app itself (DemoPhone.tsx), 393 × 852, drawing its own status bar and Dynamic Island.
 */
import Image from "next/image";
import { cx } from "@/components/ui";

export function Phone({
  src,
  alt = "",
  sizes = "330px",
  priority,
  bare,
  className,
  screenClassName,
  children,
}: {
  src?: string;
  alt?: string;
  sizes?: string;
  priority?: boolean;
  bare?: boolean;
  className?: string;
  screenClassName?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cx("@container relative", className)}>
      {/* Buttons: action, volume up and down on the left; side button and camera control on the right. */}
      <span aria-hidden className="phone-button left-[-0.75cqw] top-[19%] h-[6.5%]" />
      <span aria-hidden className="phone-button left-[-0.75cqw] top-[28%] h-[10%]" />
      <span aria-hidden className="phone-button left-[-0.75cqw] top-[40%] h-[10%]" />
      <span aria-hidden className="phone-button right-[-0.75cqw] top-[31%] h-[15%]" />
      <span aria-hidden className="phone-button right-[-0.6cqw] top-[57%] h-[8%] opacity-80" />

      {/* Titanium rim. */}
      <div className="phone-rim rounded-[15.5cqw] p-[1.15cqw]">
        {/* Black border around the display. */}
        <div className="rounded-[14.4cqw] bg-[#050505] p-[1.6cqw]">
          <div
            className={cx(
              "relative overflow-hidden rounded-[12.8cqw] bg-white",
              // A live screen is clipped to the corners too, since a frame inside can ignore the radius alone.
              bare ? "aspect-[393/852] [clip-path:inset(0_round_12.8cqw)]" : "aspect-[390/844]",
              screenClassName,
            )}
          >
            {src && <Image src={src} alt={alt} fill sizes={sizes} priority={priority} className="object-cover object-top" />}
            {children}
            {!bare && <StatusBar />}
            {!bare && <span aria-hidden className="absolute left-1/2 top-[1.35%] z-20 h-[4.2%] w-[31%] -translate-x-1/2 rounded-full bg-black" />}
          </div>
        </div>
      </div>
    </div>
  );
}

/** 9:41, signal, wifi, battery, either side of the Dynamic Island. */
function StatusBar() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-10 flex h-[6.9%] items-center justify-between pl-[10%] pr-[8.5%]">
      <span className="text-[4.4cqw] font-semibold tracking-[-0.02em] text-ink">9:41</span>
      <span className="flex items-center gap-[1.4cqw] text-ink">
        <svg viewBox="0 0 18 12" className="h-[3cqw] w-auto" fill="currentColor">
          <rect x="0" y="8" width="3" height="4" rx="1" />
          <rect x="5" y="5.5" width="3" height="6.5" rx="1" />
          <rect x="10" y="3" width="3" height="9" rx="1" />
          <rect x="15" y="0" width="3" height="12" rx="1" />
        </svg>
        <svg viewBox="0 0 16 12" className="h-[3cqw] w-auto" fill="currentColor">
          <path d="M8 2.2c2.3 0 4.4.9 6 2.4l1.2-1.3A10.4 10.4 0 0 0 8 .4C5.2.4 2.7 1.5.8 3.3L2 4.6a8.6 8.6 0 0 1 6-2.4Zm0 3.6c1.4 0 2.6.5 3.5 1.4l1.3-1.3A6.6 6.6 0 0 0 8 4c-1.9 0-3.6.7-4.8 1.9l1.3 1.3c.9-.9 2.1-1.4 3.5-1.4Zm0 3.6c-.6 0-1.1.2-1.5.6L8 11.6l1.5-1.6c-.4-.4-.9-.6-1.5-.6Z" />
        </svg>
        <svg viewBox="0 0 27 12" className="h-[3cqw] w-auto" fill="none">
          <rect x="0.5" y="0.5" width="22" height="11" rx="3.2" stroke="currentColor" opacity="0.4" />
          <rect x="2" y="2" width="19" height="8" rx="2" fill="currentColor" />
          <path d="M24.5 4v4c.8-.3 1.4-1.1 1.4-2s-.6-1.7-1.4-2Z" fill="currentColor" opacity="0.4" />
        </svg>
      </span>
    </div>
  );
}
