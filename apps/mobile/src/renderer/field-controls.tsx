// What every entry input shares, wherever it is (the form's FieldInput, the held sheet's FieldValueInput): how a
// field's text is typed (its keyboard, capitals and lines, and the date formats it is written in), a choice as a row
// of chips, and the quick fill beside a date ("Today") or a date and time ("Now"). Each input keeps its own box and
// decides what a quick fill writes: the form fills the server's day and the phone's clock, the held sheet the app's
// time zone (as the web's held entry does).
import {
  StyleSheet,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";

import type { FieldType } from "@storelah/shared/domain/enums";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE, useAppTheme } from "@/ui/tokens";

const KEYBOARD: Partial<Record<FieldType, KeyboardTypeOptions>> = {
  number: "numbers-and-punctuation",
  currency: "decimal-pad",
  date: "numbers-and-punctuation",
  datetime: "numbers-and-punctuation",
};

/** How a field's text is typed: the keyboard for its type; only free text is written in sentences, over lines. */
export function typingProps(
  type: FieldType,
): Required<Pick<TextInputProps, "keyboardType" | "autoCapitalize" | "autoCorrect" | "multiline" | "submitBehavior">> {
  const prose = type === "text";
  return {
    keyboardType: KEYBOARD[type] ?? "default",
    autoCapitalize: prose ? "sentences" : "none",
    autoCorrect: prose,
    multiline: prose,
    submitBehavior: prose ? "newline" : "blurAndSubmit",
  };
}

/** How a date and a date and time are typed: the placeholder of an empty one. */
export const TYPED_FORMAT: Partial<Record<FieldType, string>> = { date: "YYYY-MM-DD", datetime: "YYYY-MM-DD HH:MM" };

/** The quick fill a field's type offers beside its text. */
export const QUICK_FILL: Partial<Record<FieldType, "Today" | "Now">> = { date: "Today", datetime: "Now" };

export type ChipChoice<V> = { value: V; label: string };

/**
 * A choice (a select's options, or Yes and No) as a row of chips, at most one checked (`value`, compared by ===). A tap
 * on another picks it; a tap on the checked one empties the field (`onPick(null)`). Each chip's testID is
 * `${testID}-${value}`.
 */
export function ChoiceChips<V extends string | boolean>({
  label,
  choices,
  value,
  onPick,
  disabled = false,
  style,
  testID,
}: {
  /** The field's name, for the radio group. */
  label: string;
  choices: readonly ChipChoice<V>[];
  value: unknown;
  onPick: (next: V | null) => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const theme = useAppTheme();
  return (
    <View style={[styles.chips, style]} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {choices.map(({ value: choice, label: name }) => {
        const on = value === choice;
        return (
          <PressableScale
            key={String(choice)}
            onPress={() => onPick(on ? null : choice)}
            haptic="selection"
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityLabel={name}
            accessibilityState={{ checked: on }}
            testID={testID ? `${testID}-${String(choice)}` : undefined}
            style={[styles.chip, on ? { backgroundColor: theme.accent, borderColor: theme.accent } : null]}
          >
            <Text variant="label" system style={on ? { color: theme.accentInk } : undefined}>
              {name}
            </Text>
          </PressableScale>
        );
      })}
      {choices.length === 0 ? (
        <Text variant="caption" tone="ink3">
          This field has no options yet.
        </Text>
      ) : null}
    </View>
  );
}

/** The quick fill beside a date or a date and time ("Today", "Now"), a full 44pt tall like the text beside it. */
export function QuickFill({
  label,
  field,
  onPress,
  disabled = false,
  testID,
}: {
  label: string;
  /** The field's name: VoiceOver reads "Now for Paid at". */
  field: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      haptic="selection"
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${label} for ${field}`}
      testID={testID}
      style={styles.quick}
    >
      <Text variant="label" system tone="accent">
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
  chip: {
    minHeight: 36,
    paddingHorizontal: SPACE.md - 2,
    justifyContent: "center",
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.bg,
  },
  quick: { minHeight: 44, justifyContent: "center", paddingHorizontal: SPACE.xs },
});
