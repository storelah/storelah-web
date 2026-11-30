// `card`: the grey card every Expenses card is drawn in (`poc.html` `.card`). What sits on it knows (OnCardContext):
// a button's white there is the page's grey off it.
//
// On a template's app page (board v93, round 53: `.apage .abody > .card`) the page is white and a card has no fill and
// no corners, only a hairline on top, 16 above what it holds: its buttons take the grey again, as off a card. Home's
// glance and the template's phone keep the grey card.
import { createContext, useContext } from "react";
import { StyleSheet, View } from "react-native";

import { COLORS, RADII } from "@/ui/tokens";

import { Kids, useTree, type BlockProps } from "./bind";

/** Whether a block is drawn on a card's grey. */
export const OnCardContext = createContext(false);

/** Whether the cards are drawn on a template's white app page (AppPage provides it). */
export const WhitePageContext = createContext(false);

export function CardBlock({ node }: BlockProps) {
  const { componentId } = useTree();
  const white = useContext(WhitePageContext);
  return (
    <View style={white ? styles.onPage : styles.card} testID={`card-${componentId}`}>
      <OnCardContext.Provider value={!white}>
        <Kids kids={node.kids} />
      </OnCardContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  // `.apage .abody > .card`: no fill, no corners, padding 16 0 0 under a 1 pt line.
  onPage: { paddingTop: 16, borderTopWidth: 1, borderTopColor: COLORS.line },
});
