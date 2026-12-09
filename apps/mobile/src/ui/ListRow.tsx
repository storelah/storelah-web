import { Children, createContext, Fragment, isValidElement, useContext, type ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { Card } from "./Card";

import { label as platformLabel } from "./copy";
import { ICON_SIZE, Icon, type IconName } from "./Icon";
import { PressableScale } from "./Pressable";
import { Text } from "./Text";
import { FONTS, SPACE, useInk, type Tone } from "./tokens";

/**
 * Account Settings' grouped look's type (board v127 `.acp`, `poc.html` 4058-4098), for its sections and cards too: a
 * section's title ("This Week", "Connected Now"; `.ac-h`) 600 20/26, and the small grey line under a row's or a card's
 * words (`.ac-t small`, `.ac-q small`, `.ac-way small`, `.ac-who small`) 13/18.
 */
export const GROUPED_TYPE = {
  head: { fontFamily: FONTS.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.2 },
  small: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18 },
} as const;

/** Rows inside a grouped ListSection (board v127 `.acp .ac-row`): 52 high, the sub line 13/18, 1 under the title. */
const GroupedRows = createContext(false);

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
  const grouped = useContext(GroupedRows);
  const title = verbatim ? written : platformLabel(written);
  const value = writtenValue ? platformLabel(writtenValue) : undefined;
  const body = (
    <>
      {icon ? <Icon name={icon} tone={destructive ? "bad" : iconTone} /> : null}
      <View style={[styles.text, grouped && styles.groupedText]}>
        <Text variant="body" tone={destructive ? "bad" : "ink"} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" style={grouped ? styles.groupedSub : undefined} numberOfLines={2}>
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
      <View style={[styles.row, grouped && styles.groupedRow]} testID={testID}>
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
      style={[styles.row, grouped && styles.groupedRow]}
    >
      {body}
    </PressableScale>
  );
}

/**
 * The hairline between rows: it starts under the title, past the icon when the rows have one (iOS inset grouped). In a
 * grouped section it stops 16 short of either edge, as the board's rows' line inside `.list`'s 16 padding.
 */
export function ListDivider({ icons = true, grouped = false }: { icons?: boolean; grouped?: boolean }) {
  const ink = useInk();
  return (
    <View
      style={[
        styles.divider,
        { backgroundColor: ink.line },
        icons && styles.dividerPastIcon,
        grouped && styles.dividerGrouped,
      ]}
    />
  );
}

/**
 * A card of ListRows with a ListDivider between each pair. Empty children (false, null) are skipped. `grouped` draws it
 * as account Settings' grouped list (board v127 `.list` in `.acp`): the grey card with no edge or shadow, rows with no
 * icon, 52 high, the hairline inset 16 on both sides.
 */
export function ListSection({
  children,
  icons = true,
  grouped = false,
}: {
  children: ReactNode;
  icons?: boolean;
  grouped?: boolean;
}) {
  return (
    <Card padded={false} grouped={grouped}>
      <GroupedRows.Provider value={grouped}>
        {Children.toArray(children).map((child, i) => (
          // toArray keeps each child's own key (prefixed, so unique): keying by index would remount or reuse the wrong
          // row when a list reorders or shrinks.
          <Fragment key={isValidElement(child) && child.key != null ? child.key : i}>
            {i > 0 ? <ListDivider icons={icons && !grouped} grouped={grouped} /> : null}
            {child}
          </Fragment>
        ))}
      </GroupedRows.Provider>
    </Card>
  );
}

const styles = StyleSheet.create({
  divider: { height: StyleSheet.hairlineWidth, marginLeft: SPACE.md },
  dividerPastIcon: { marginLeft: SPACE.md + ICON_SIZE + SPACE.md },
  dividerGrouped: { marginHorizontal: SPACE.md },
  row: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
  },
  text: { flex: 1, gap: 2 },
  // `.acp .ac-row`: at least 52 high; `.ac-t`: the sub line 1 under the title, `.ac-t small` 13/18.
  groupedRow: { minHeight: 52 },
  groupedText: { gap: 1 },
  groupedSub: GROUPED_TYPE.small,
});
