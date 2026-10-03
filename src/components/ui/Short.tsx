"use client";

/**
 * A shortened number (1.2K, RM 3.4M) that reveals its exact figure: a tooltip on hover with a mouse, a tap to switch to
 * the full figure on a touch screen (tap again to shorten). Plain text when nothing was shortened.
 */
import { useState } from "react";

export function Short({ short, full }: { short: string; full: string }) {
  const [open, setOpen] = useState(false);
  if (short === full) return <>{short}</>;
  return (
    <span
      title={full}
      aria-label={full}
      onClick={(e) => {
        e.stopPropagation();
        setOpen((o) => !o);
      }}
      className="cursor-help"
    >
      {open ? full : short}
    </span>
  );
}
