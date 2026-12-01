// What sits inside a plain card, where the card is drawn. On the light page (and the dark band, and a colour card) the
// card's fill is the ground's `bg` and a well in it the ground's `surface`, as before. On the dark page a card is the
// raised `--surface` (cardLook, board v103's dark `:root`), so `surface` would vanish into it: there a well is
// `--surface-2`, a step lighter, and the card's own fill is `--surface`.
import { PAGE_DARK_INK, type Ink } from "@/ui/tokens";

/** A well, an empty cell or a soft chip inside a plain card where `ink` is drawn. */
export function wellOn(ink: Ink): string {
  return ink === PAGE_DARK_INK ? ink.surface2 : ink.surface;
}

/** The plain card's own fill where `ink` is drawn: something cut to the card's colour (an empty day, a raised tile). */
export function cardFillOn(ink: Ink): string {
  return ink === PAGE_DARK_INK ? ink.surface : ink.bg;
}
