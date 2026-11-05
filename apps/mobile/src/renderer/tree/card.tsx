// `card`: the grey card every Expenses card is drawn in (`poc.html` `.card`).
import { StyleSheet, View } from "react-native";

import { COLORS, RADII } from "@/ui/tokens";

import { Kids, useTree, type BlockProps } from "./bind";

export function CardBlock({ node }: BlockProps) {
  const { componentId } = useTree();
  return (
    <View style={styles.card} testID={`card-${componentId}`}>
      <Kids kids={node.kids} />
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
