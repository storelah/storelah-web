// `card`: the grey card every Expenses card is drawn in (`poc.html` `.card`). What sits on it knows (OnCardContext):
// a button's white there is the page's grey off it.
import { createContext } from "react";
import { StyleSheet, View } from "react-native";

import { COLORS, RADII } from "@/ui/tokens";

import { Kids, useTree, type BlockProps } from "./bind";

/** Whether a block is drawn on a card's grey. */
export const OnCardContext = createContext(false);

export function CardBlock({ node }: BlockProps) {
  const { componentId } = useTree();
  return (
    <View style={styles.card} testID={`card-${componentId}`}>
      <OnCardContext.Provider value>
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
});
