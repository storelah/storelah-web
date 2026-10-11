/**
 * Magic UI Ripple (https://magicui.design/docs/components/ripple), vendored from its registry
 * (https://magicui.design/r/ripple.json; its keyframes live in src/app/(marketing)/marketing.css as `.animate-ripple`).
 * Local changes: `cx` in place of `cn`, and the ring colour is a prop (`color`, any CSS colour; the fill is a faint
 * tint of it) instead of the shadcn foreground token.
 */
import React, { type ComponentPropsWithoutRef, type CSSProperties } from "react"

import { cx } from "@/components/ui"

interface RippleProps extends ComponentPropsWithoutRef<"div"> {
  mainCircleSize?: number
  mainCircleOpacity?: number
  numCircles?: number
  /** Ring colour as "r g b" channels, e.g. "143 184 255". */
  color?: string
}

export const Ripple = React.memo(function Ripple({
  mainCircleSize = 210,
  mainCircleOpacity = 0.24,
  numCircles = 8,
  color = "255 255 255",
  className,
  ...props
}: RippleProps) {
  return (
    <div className={cx("pointer-events-none absolute inset-0 select-none", className)} {...props}>
      {Array.from({ length: numCircles }, (_, i) => {
        const size = mainCircleSize + i * 70
        const opacity = mainCircleOpacity - i * 0.03
        return (
          <div
            key={i}
            className="animate-ripple absolute rounded-full border"
            style={
              {
                "--i": i,
                width: `${size}px`,
                height: `${size}px`,
                opacity,
                animationDelay: `${i * 0.06}s`,
                borderStyle: "solid",
                borderWidth: "1px",
                borderColor: `rgb(${color})`,
                background: `rgb(${color} / 0.06)`,
                top: "50%",
                left: "50%",
                transform: "translate(-50%, -50%) scale(1)",
              } as CSSProperties
            }
          />
        )
      })}
    </div>
  )
})

Ripple.displayName = "Ripple"
