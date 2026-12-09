// The form parts the Settings view and its sheets share: a labelled text field and a row of pills to pick one option
// from. Labels sit above their fields (HIG forms), every control keeps a 44pt target and says what it is to VoiceOver.
import { StyleSheet, TextInput, View, type TextInputProps } from "react-native";

import { haptic } from "@/ui/haptics";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import {
  caretOf,
  FONTS,
  RADII,
  SPACE,
  strongFill,
  TYPE,
  useAppTheme,
  useTheme,
  useThemedStyles,
  type ThemeLook,
} from "@/ui/tokens";

export type TextFieldProps = Omit<TextInputProps, "style" | "placeholderTextColor"> & {
  label: string;
  /** A short line under the field: what goes in it, or a limit. */
  hint?: string;
  testID?: string;
};

export function TextField({ label, hint, multiline, testID, ...input }: TextFieldProps) {
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.field}>
      <Text variant="label" tone="ink2">
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor={t.placeholder}
        keyboardAppearance={t.keyboard}
        {...caretOf(t)}
        multiline={multiline}
        testID={testID}
        style={[styles.input, themed.box, themed.words, multiline && styles.multiline]}
        {...input}
      />
      {hint ? (
        <Text variant="caption" tone="ink3">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export type PillOption<T extends string> = { value: T; label: string };

/** A radio group drawn as wrapping pills; the picked one is filled with the app's accent. */
export function OptionPills<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled = false,
  testID,
}: {
  label: string;
  options: readonly PillOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  disabled?: boolean;
  testID?: string;
}) {
  const theme = useAppTheme();
  const page = useTheme();
  const themed = useThemedStyles(makeThemed);
  // The picked pill in the app's accent, or, where the default near-black would vanish on the dark page, the ink.
  const fill = strongFill(theme, page.ink);
  return (
    <View style={styles.field}>
      <Text variant="label" tone="ink2">
        {label}
      </Text>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.pills} testID={testID}>
        {options.map(({ value: option, label: name }) => {
          const on = option === value;
          return (
            <PressableScale
              key={option}
              onPress={() => {
                if (on) return;
                haptic.selection();
                onChange(option);
              }}
              disabled={disabled}
              accessibilityRole="radio"
              accessibilityLabel={name}
              accessibilityState={{ checked: on, disabled }}
              testID={testID ? `${testID}-${option}` : undefined}
              style={[styles.pill, themed.box, on && { backgroundColor: fill.bg, borderColor: fill.bg }]}
            >
              <Text variant="label" system style={{ color: on ? fill.ink : page.ink.ink }}>
                {name}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: SPACE.xs + 2 },
  input: {
    minHeight: 44,
    paddingHorizontal: SPACE.md - 4,
    paddingVertical: SPACE.sm + 2,
    fontFamily: FONTS.regular,
    fontSize: TYPE.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.md,
    borderCurve: "continuous",
  },
  multiline: { minHeight: 88, textAlignVertical: "top" },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
  pill: {
    minHeight: 36,
    paddingHorizontal: SPACE.md - 2,
    justifyContent: "center",
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
  },
});

// Colour only, one set per scheme (useThemedStyles): a field or an unpicked pill on the page, its words in ink and its
// stronger hairline.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    box: { backgroundColor: t.ink.bg, borderColor: t.ink.lineStrong },
    words: { color: t.ink.ink },
  });
