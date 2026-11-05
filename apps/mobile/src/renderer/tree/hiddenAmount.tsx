// `hiddenAmount`: the salary behind a shimmering bar, with its eye (`poc.html` `.cfig.income`). The eye also covers Money
// in on the calendar, and goes back to hidden only on a cold start.
import { Pressable, StyleSheet, View } from "react-native";

import { formatValue, valueOf } from "@storelah/shared/blocks/bind";

import { Text } from "@/ui/Text";
import { COLORS, FONTS } from "@/ui/tokens";

import { useBound, useStateValue, type BlockProps } from "./bind";
import { HiddenBar } from "./hiddenBar";
import { EyeGlyph } from "./icons";

export function HiddenAmountBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const [shown, setShown] = useStateValue(node.show as string);
  const { value: written } = node;
  return (
    <View style={styles.row}>
      {shown ? (
        <Text style={styles.big} numberOfLines={1} tabular testID={`${node.id}-shown`}>
          {formatValue(valueOf(written, scope), node.format as string)}
        </Text>
      ) : (
        <View style={styles.covered}>
          <Text style={styles.big}>RM</Text>
          <HiddenBar size="big" />
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={shown ? "Hide the amount" : "Show the amount"}
        accessibilityState={{ selected: !!shown }}
        onPress={() => setShown(!shown)}
        style={styles.eye}
        testID={`${node.id}-eye`}
      >
        <EyeGlyph color={COLORS.ink3} off={!shown} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 8 },
  covered: { flexDirection: "row", alignItems: "center", gap: 8 },
  big: { fontFamily: FONTS.semibold, fontSize: 32, lineHeight: 38, letterSpacing: -0.6, color: COLORS.ink },
  eye: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
});
