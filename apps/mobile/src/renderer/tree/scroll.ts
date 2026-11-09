// How a card's tap moves the page it's on. The app page provides it, from features/app/scroll-anchor.ts. Elsewhere there
// is none, and a `scrollTo` does nothing.
import { createContext } from "react";
import type { View } from "react-native";

export type TreeScroll = {
  /** Brings a card's top to just under the bar; with `from`, the point that far down the card. */
  toCard: (componentId: string, from?: number) => void;
  /** Brings a card's foot above the floating bar, allowing for `grow` pt it's about to gain. */
  showFoot: (componentId: string, grow: number) => void;
  /** Brings the end of the page into view. */
  toEnd: () => void;
  /**
   * Brings a block's foot above the floating bar, allowing for `grow` pt it's about to gain, but never its top under the
   * bar (`poc.html` tdShowBelow): a day opened on To-do's week.
   */
  showBelow: (view: View, grow: number) => void;
};

export const TreeScrollContext = createContext<TreeScroll | null>(null);
