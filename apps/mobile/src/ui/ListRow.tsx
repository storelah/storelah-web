import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { Card } from "./Card";

import { label as platformLabel } from "./copy";
import { ICON_SIZE, Icon, type IconName } from "./Icon";
import { PressableScale } from "./Pressable";
import { Text } from "./Text";
import { SPACE, useInk, type Tone } from "./tokens";

export type ListRowProps = {
  /** Written in title case; shown in sentence case on Android (ui/copy.ts). */
  title: string;
  /** Show `title` exactly as given: user content such as a template's name. */
  verbatim?: boolean;
  subtitle?: string;
  icon?: IconName;
  iconTone?: Tone;
  /** A short value on the trailing edge (a count, a status): the app's own copy, cased like `title`. */
  value?: string;
  /** Pressable rows show a chevron (unless `accessory` is `none`) and announce as buttons (or `link` when they leave the app). */
  onPress?: () => void;
  accessibilityRole?: "button" | "link";
  accessibilityHint?: string;
  destructive?: boolean;
  /** `chevron` (default) drills into a subview; `none` is for rows that act in place (Sign Out). */
  accessory?: "chevron" | "none";
  /** The row's action is running: a spinner takes the trailing slot and the row stops taking presses. */
  busy?: boolean;
  testID?: string;
};

export function ListRow({
  title: written,
  verbatim = false,
  subtitle,
  icon,
  iconTone = "ink2",
  value: writtenValue,
  onPress,
  accessibilityRole = "button",
  accessibilityHint,
  destructive,
  accessory = "chevron",
  busy = false,
  testID,
}: ListRowProps) {
  const ink = useInk();
  const title = verbatim ? written : platformLabel(written);
  const value = writtenValue ? platformLabel(writtenValue) : undefined;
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
      {busy ? (
        <ActivityIndicator color={ink.ink2} testID={testID ? `${testID}-busy` : undefined} />
      ) : onPress && accessory === "chevron" ? (
        <Icon name="chevronRight" size={16} tone="ink3" />
      ) : null}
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
      accessibilityState={busy ? { busy: true, disabled: true } : undefined}
      disabled={busy}
      testID={testID}
      style={styles.row}
    >
      {body}
    </PressableScale>
  );
}

/** The hairline between rows: it starts under the title, past the icon when the rows have one (iOS inset grouped). */
export function ListDivider({ icons = true }: { icons?: boolean }) {
  const ink = useInk();
  return <View style={[styles.divider, { backgroundColor: ink.line }, icons && styles.dividerPastIcon]} />;
}

/** A card of ListRows with a ListDivider between each pair. Empty children (false, null) are skipped. */
export function ListSection({ children, icons = true }: { children: ReactNode; icons?: boolean }) {
  return (
    <Card padded={false}>
      {Children.toArray(children).map((child, i) => (
        // toArray keeps each child's own key (prefixed, so unique): keying by index would remount or reuse the wrong row
        // when a list reorders or shrinks.
        <Fragment key={isValidElement(child) && child.key != null ? child.key : i}>
          {i > 0 ? <ListDivider icons={icons} /> : null}
          {child}
        </Fragment>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  divider: { height: StyleSheet.hairlineWidth, marginLeft: SPACE.md },
  dividerPastIcon: { marginLeft: SPACE.md + ICON_SIZE + SPACE.md },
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
