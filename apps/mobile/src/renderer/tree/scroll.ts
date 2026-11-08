// How a card's tap moves the page it's on. The app page provides it, from features/app/scroll-anchor.ts. Elsewhere there
// is none, and a `scrollTo` does nothing.
import { createContext } from "react";

export type TreeScroll = {
  /** Brings a card's top to just under the bar; with `from`, the point that far down the card. */
  toCard: (componentId: string, from?: number) => void;
  /** Brings a card's foot above the floating bar, allowing for `grow` pt it's about to gain. */
  showFoot: (componentId: string, grow: number) => void;
  /** Brings the end of the page into view. */
  toEnd: () => void;
};

export const TreeScrollContext = createContext<TreeScroll | null>(null);
