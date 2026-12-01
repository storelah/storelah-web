// `hiddenAmount`: the salary behind a shimmering bar, with its eye (`poc.html` `.cfig.income`). The eye also covers Money
// in on the calendar and in the pay month's sheet, and goes back to hidden only on a cold start.
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { formatValue, valueOf } from "@storelah/shared/blocks/bind";
import { currencyOf } from "@storelah/shared/money/currency";

import { Text } from "@/ui/Text";
import { FONTS, useTheme } from "@/ui/tokens";

import { useBound, useStateValue, type BlockProps } from "./bind";
import { HiddenBar } from "./hiddenBar";
import { EyeGlyph } from "./icons";

/** The eye that shows or hides an amount (`poc.html` `.eye-btn`, in `--ink-3`, the secondary words' grey). */
export function EyeButton({
  shown,
  onPress,
  style,
  testID,
}: {
  shown: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const quiet = useTheme().secondaryText;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={shown ? "Hide the amount" : "Show the amount"}
      accessibilityState={{ selected: shown }}
      onPress={onPress}
      style={[styles.eye, style]}
      testID={testID}
    >
      <EyeGlyph color={quiet} off={!shown} />
    </Pressable>
  );
}

export function HiddenAmountBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const [shown, setShown] = useStateValue(node.show as string);
  const { value: written } = node;
  const ink = { color: useTheme().ink.ink };
  return (
    <View style={styles.row}>
      {shown ? (
        <Text style={[styles.big, ink]} numberOfLines={1} tabular testID={`${node.id}-shown`}>
          {formatValue(valueOf(written, scope), node.format as string, scope.currency)}
        </Text>
      ) : (
        <View style={styles.covered}>
          <Text style={[styles.big, ink]}>{currencyOf(scope.currency).symbol}</Text>
          <HiddenBar size="big" />
        </View>
      )}
      <EyeButton shown={!!shown} onPress={() => setShown(!shown)} testID={`${node.id}-eye`} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  covered: { flexDirection: "row", alignItems: "center", gap: 8 },
  big: { fontFamily: FONTS.semibold, fontSize: 32, lineHeight: 38, letterSpacing: -0.6 },
  eye: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
});
