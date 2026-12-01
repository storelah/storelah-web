// `card`: the grey card every Expenses card is drawn in (`poc.html` `.card`). What sits on it knows (OnCardContext):
// a button's white there is the page's grey off it.
//
// On a template's app page (board v93, round 53: `.apage .abody > .card`) the page is white and a card has no fill and
// no corners, only a hairline on top, 16 above what it holds: its buttons take the grey again, as off a card. On the
// template's phone (a glance: board v103 tdHomePreview, D-td-template) it is bare, with no fill and no line: To-do's
// "Schedule" sits straight on the page.
import { createContext, useContext } from "react";
import { StyleSheet, View } from "react-native";

import { RADII, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useGlance } from "../glance";
import { Kids, useTree, type BlockProps } from "./bind";

/** Whether a block is drawn on a card's grey. */
export const OnCardContext = createContext(false);

/** Whether the cards are drawn on a template's white app page (AppPage provides it). */
export const WhitePageContext = createContext(false);

export function CardBlock({ node }: BlockProps) {
  const { componentId } = useTree();
  const white = useContext(WhitePageContext);
  const bare = useGlance() && !white;
  const themed = useThemedStyles(makeThemed);
  return (
    <View
      style={white ? [styles.onPage, themed.onPage] : bare ? null : [styles.card, themed.card]}
      testID={`card-${componentId}`}
    >
      <OnCardContext.Provider value={!white && !bare}>
        <Kids kids={node.kids} />
      </OnCardContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  // `.apage .abody > .card`: no fill, no corners, padding 16 0 0 under a 1 pt line.
  onPage: { paddingTop: 16, borderTopWidth: 1 },
});

// Colour only, one set per scheme (useThemedStyles): the card's grey (`--surface`) and the app page's hairline.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    card: { backgroundColor: t.ink.surface },
    onPage: { borderTopColor: t.ink.line },
  });
