// A place (a `location` field's value) wherever an entry is shown: its words after a small map pin, and a tap opens it
// in Google Maps (the coordinates when the phone gave them, else the words as a search: @storelah/shared/location
// mapsUrl). The web's twin is src/components/FieldValue.tsx LocationLink.
import { Linking, StyleSheet, View, type StyleProp, type TextStyle } from "react-native";

import { asLocation, mapsUrl } from "@storelah/shared/location";

import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

export function openInMaps(value: unknown): void {
  const url = mapsUrl(value);
  if (url) void Linking.openURL(url).catch(() => {});
}

export function LocationLink({
  value,
  variant = "body",
  numberOfLines,
  textStyle,
  testID,
}: {
  value: unknown;
  variant?: "body" | "caption" | "label";
  numberOfLines?: number;
  textStyle?: StyleProp<TextStyle>;
  testID?: string;
}) {
  const loc = asLocation(value);
  if (!loc) return null;
  return (
    <PressableScale
      onPress={() => openInMaps(loc)}
      feedback="opacity"
      accessibilityRole="link"
      accessibilityLabel={`${loc.label}, open in Google Maps`}
      testID={testID}
      style={styles.row}
    >
      <View style={styles.pin}>
        <Icon name="mapPin" size={variant === "caption" ? 12 : 14} tone="ink3" />
      </View>
      <Text variant={variant} numberOfLines={numberOfLines} style={[styles.words, textStyle]}>
        {loc.label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.xs, flexShrink: 1 },
  pin: { paddingTop: 3 },
  words: { flexShrink: 1, textDecorationLine: "underline" },
});
