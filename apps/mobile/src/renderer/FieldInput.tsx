// One field of an entry form (web FormComponent's inputs): the native control for its type, its label (with the unit
// or currency), the field's description as a hint and its inline error. Text inputs are uncontrolled (defaultValue,
// every change reported up through `onChange` into the form's ref), so typing never re-renders the form; a quick
// fill ("Today", "Now") reseeds the input by remounting it.
import { memo, useState } from "react";
import { StyleSheet, Switch, TextInput, View, type KeyboardTypeOptions } from "react-native";

import { optionsOf, type EntryField, type RawValue } from "@/lib/validate";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, RADII, SPACE, TYPE, useAppTheme } from "@/ui/tokens";

export type FieldInputProps = {
  field: EntryField & { description?: string };
  /** Reports every change; `undefined` clears the field. */
  onChange: (key: string, value: RawValue) => void;
  /** The server's day, for "Today" on a date field. */
  today: string;
  error?: string;
  editable?: boolean;
  testID?: string;
};

const pad2 = (n: number) => String(n).padStart(2, "0");
/** The phone's local date and time as the input spells it: "2026-10-16 09:30". */
export function localStamp(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** The label line: "Amount (MYR)", "Weight (kg)", "Lift *". */
export function fieldLabel(field: EntryField): string {
  const o = optionsOf(field);
  const unit = field.type === "currency" ? ` (${o.currency ?? "MYR"})` : o.unit ? ` (${o.unit})` : "";
  return `${field.label}${field.required ? " *" : ""}${unit}`;
}

const KEYBOARD: Partial<Record<EntryField["type"], KeyboardTypeOptions>> = {
  number: "numbers-and-punctuation",
  currency: "decimal-pad",
  date: "numbers-and-punctuation",
  datetime: "numbers-and-punctuation",
};

function placeholderOf(field: FieldInputProps["field"]): string | undefined {
  const o = optionsOf(field);
  if (field.type === "date") return o.defaultNow ? "Today if left blank" : "YYYY-MM-DD";
  if (field.type === "datetime") return o.defaultNow ? "Now if left blank" : "YYYY-MM-DD HH:MM";
  return field.description || undefined;
}

function Choices({
  field,
  onChange,
  editable,
  testID,
}: Pick<FieldInputProps, "field" | "onChange" | "editable" | "testID">) {
  const theme = useAppTheme();
  const [value, setValue] = useState<string | null>(null);
  const choices = optionsOf(field).choices ?? [];
  return (
    <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel={field.label}>
      {choices.map(({ value: choice, label }) => {
        const on = value === choice;
        return (
          <PressableScale
            key={choice}
            onPress={() => {
              const next = on ? null : choice;
              setValue(next);
              onChange(field.key, next);
            }}
            haptic="selection"
            disabled={!editable}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: on }}
            testID={testID ? `${testID}-${choice}` : undefined}
            style={[styles.choice, on ? { backgroundColor: theme.accent, borderColor: theme.accent } : null]}
          >
            <Text variant="label" system style={on ? { color: theme.accentInk } : undefined}>
              {label}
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

function YesNo({
  field,
  onChange,
  editable,
  testID,
}: Pick<FieldInputProps, "field" | "onChange" | "editable" | "testID">) {
  const theme = useAppTheme();
  const [on, setOn] = useState(false);
  return (
    <View style={styles.switchRow}>
      <Text tone="ink2" style={styles.grow}>
        {on ? "Yes" : "No"}
      </Text>
      <Switch
        value={on}
        disabled={!editable}
        onValueChange={(next) => {
          setOn(next);
          // Like the web checkbox: an untouched switch sends nothing, a touched one sends what it shows.
          onChange(field.key, next);
        }}
        trackColor={{ true: theme.accent, false: COLORS.surface2 }}
        accessibilityLabel={field.label}
        testID={testID}
      />
    </View>
  );
}

function TypedInput({ field, onChange, today, error, editable = true, testID }: FieldInputProps) {
  // Bumped by a quick fill so the uncontrolled input takes the new text.
  const [seed, setSeed] = useState({ n: 0, text: "" });
  const quick =
    field.type === "date"
      ? { label: "Today", text: () => today }
      : field.type === "datetime"
        ? { label: "Now", text: () => localStamp(new Date()) }
        : null;
  const fill = () => {
    if (!quick) return;
    const text = quick.text();
    setSeed((s) => ({ n: s.n + 1, text }));
    onChange(field.key, text);
  };
  const multiline = field.type === "text";
  return (
    <View style={styles.inputRow}>
      <TextInput
        key={seed.n}
        defaultValue={seed.text}
        onChangeText={(text) => onChange(field.key, text)}
        editable={editable}
        placeholder={placeholderOf(field)}
        placeholderTextColor={COLORS.ink3}
        keyboardType={KEYBOARD[field.type] ?? "default"}
        autoCapitalize={multiline ? "sentences" : "none"}
        autoCorrect={multiline}
        multiline={multiline}
        submitBehavior={multiline ? "newline" : "blurAndSubmit"}
        accessibilityLabel={fieldLabel(field)}
        accessibilityHint={error}
        testID={testID}
        style={[styles.input, multiline && styles.multiline, error ? styles.inputBad : null]}
      />
      {quick ? (
        <PressableScale
          onPress={fill}
          haptic="selection"
          disabled={!editable}
          accessibilityRole="button"
          accessibilityLabel={`${quick.label} for ${field.label}`}
          testID={testID ? `${testID}-quick` : undefined}
          style={styles.quick}
        >
          <Text variant="label" system tone="accent">
            {quick.label}
          </Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

function FieldInputImpl(props: FieldInputProps) {
  const { field, error, testID } = props;
  const editable = props.editable ?? true;
  const control =
    field.type === "select" ? (
      <Choices field={field} onChange={props.onChange} editable={editable} testID={testID} />
    ) : field.type === "boolean" ? (
      <YesNo field={field} onChange={props.onChange} editable={editable} testID={testID} />
    ) : (
      <TypedInput {...props} editable={editable} />
    );
  return (
    <View style={styles.field}>
      <Text variant="label" tone="ink2">
        {fieldLabel(field)}
      </Text>
      {control}
      {error ? (
        <Text variant="caption" tone="bad" accessibilityRole="alert" testID={testID ? `${testID}-error` : undefined}>
          {error}
        </Text>
      ) : field.description && field.type !== "text" && field.type !== "date" && field.type !== "datetime" ? (
        <Text variant="caption" tone="ink3">
          {field.description}
        </Text>
      ) : null}
    </View>
  );
}

/** Memoised: a submit re-renders only the fields whose error changed. */
export const FieldInput = memo(FieldInputImpl);

const styles = StyleSheet.create({
  field: { gap: SPACE.xs + 2 },
  inputRow: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  input: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: SPACE.md - 4,
    paddingVertical: SPACE.sm + 2,
    fontFamily: FONTS.regular,
    fontSize: TYPE.lg,
    color: COLORS.ink,
    backgroundColor: COLORS.bg,
    borderColor: COLORS.lineStrong,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.md,
    borderCurve: "continuous",
  },
  multiline: { minHeight: 76, textAlignVertical: "top" },
  inputBad: { borderColor: COLORS.bad, borderWidth: 1 },
  quick: { minHeight: 44, justifyContent: "center", paddingHorizontal: SPACE.xs },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm },
  choice: {
    minHeight: 36,
    paddingHorizontal: SPACE.md - 2,
    justifyContent: "center",
    borderRadius: RADII.pill,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.bg,
  },
  switchRow: { flexDirection: "row", alignItems: "center", minHeight: 44, gap: SPACE.sm },
  grow: { flex: 1 },
});
