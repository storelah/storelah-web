import { StyleSheet, View } from "react-native";

import { Icon, type IconName } from "./Icon";
import { PressableScale } from "./Pressable";
import { Text } from "./Text";
import { SPACE, type Tone } from "./tokens";

export type ListRowProps = {
  title: string;
  subtitle?: string;
  icon?: IconName;
  iconTone?: Tone;
  /** A short value on the trailing edge (a count, a status). */
  value?: string;
  /** Pressable rows show a chevron and announce as buttons (or `link` when they leave the app). */
  onPress?: () => void;
  accessibilityRole?: "button" | "link";
  accessibilityHint?: string;
  destructive?: boolean;
  testID?: string;
};

export function ListRow({
  title,
  subtitle,
  icon,
  iconTone = "ink2",
  value,
  onPress,
  accessibilityRole = "button",
  accessibilityHint,
  destructive,
  testID,
}: ListRowProps) {
  const body = (
    <>
      {icon ? <Icon name={icon} tone={destructive ? "bad" : iconTone} /> : null}
      <View style={styles.text}>
        <Text variant="body" tone={destructive ? "bad" : "ink"} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text variant="label" tone="ink2" tabular testID={testID ? `${testID}-value` : undefined}>
          {value}
        </Text>
      ) : null}
      {/* ink3 is for decoration and disabled states only: the chevron repeats what the row's role says. */}
      {onPress ? <Icon name="chevronRight" size={16} tone="ink3" /> : null}
    </>
  );

  if (!onPress) {
    return (
      <View style={styles.row} testID={testID}>
        {body}
      </View>
    );
  }
  const label = [title, subtitle, value].filter(Boolean).join(", ");
  return (
    <PressableScale
      onPress={onPress}
      feedback="opacity"
      accessibilityRole={accessibilityRole}
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      testID={testID}
      style={styles.row}
    >
      {body}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
  },
  text: { flex: 1, gap: 2 },
});
