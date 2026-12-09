// One field of an entry form (web FormComponent's inputs): the native control for its type, its label (with the unit
// or currency), the field's description as a hint and its inline error. Text inputs are uncontrolled (defaultValue,
// every change reported up through `onChange` into the form's ref), so typing never re-renders the form; a quick
// fill ("Today", "Now") reseeds the input by remounting it. The typing, the choice chips and the quick fill are the
// ones every entry input shares (field-controls.tsx).
import { memo, useState } from "react";
import { StyleSheet, Switch, TextInput, View } from "react-native";

import { isUnnamedHere, placeInputText } from "@storelah/shared/location";

import { optionsOf, type EntryField, type RawValue } from "@/lib/validate";
import { Text } from "@/ui/Text";
import {
  caretOf,
  FONTS,
  RADII,
  accentShows,
  SPACE,
  TYPE,
  useAppTheme,
  useTheme,
  useThemedStyles,
  type ThemeLook,
} from "@/ui/tokens";

import { ChoiceChips, QUICK_FILL, QuickFill, TYPED_FORMAT, typingProps, UseLocation } from "./field-controls";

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
/** The date and time on the phone's own clock as the input spells it: "2026-10-16 09:30" (what fromInput reads back). */
export function phoneStamp(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** The label line: "Amount (MYR)", "Weight (kg)", "Lift *". */
export function fieldLabel(field: EntryField): string {
  const o = optionsOf(field);
  const unit = field.type === "currency" ? ` (${o.currency ?? "MYR"})` : o.unit ? ` (${o.unit})` : "";
  return `${field.label}${field.required ? " *" : ""}${unit}`;
}

function placeholderOf(field: FieldInputProps["field"]): string | undefined {
  const quick = QUICK_FILL[field.type];
  if (quick) return optionsOf(field).defaultNow ? `${quick} if left blank` : TYPED_FORMAT[field.type];
  return field.description || undefined;
}

function Choices({
  field,
  onChange,
  editable,
  testID,
}: Pick<FieldInputProps, "field" | "onChange" | "editable" | "testID">) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <ChoiceChips
      label={field.label}
      choices={optionsOf(field).choices ?? []}
      value={value}
      onPick={(next) => {
        setValue(next);
        onChange(field.key, next);
      }}
      disabled={!editable}
      testID={testID}
    />
  );
}

function YesNo({
  field,
  onChange,
  editable,
  testID,
}: Pick<FieldInputProps, "field" | "onChange" | "editable" | "testID">) {
  const theme = useAppTheme();
  const page = useTheme();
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
        // The accent, or the brand's blue where the accent would vanish (the default near-black on the dark page; the
        // board's switch, `.ios-sw[aria-checked="true"]`, is the brand's).
        trackColor={{ true: accentShows(theme, page.ink.bg) ? theme.accent : page.brand, false: page.ink.surface2 }}
        accessibilityLabel={field.label}
        testID={testID}
      />
    </View>
  );
}

function TypedInput({ field, onChange, today, error, editable = true, testID }: FieldInputProps) {
  // Bumped by a quick fill so the uncontrolled input takes the new text.
  const [seed, setSeed] = useState({ n: 0, text: "" });
  const quick = QUICK_FILL[field.type];
  const fill = () => {
    // "Today" is the server's day; "Now" the phone's clock, which fromInput reads back as the phone's own time.
    const text = field.type === "date" ? today : phoneStamp(new Date());
    setSeed((s) => ({ n: s.n + 1, text }));
    onChange(field.key, text);
  };
  const typing = typingProps(field.type);
  const page = useTheme();
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.inputRow}>
      <TextInput
        key={seed.n}
        defaultValue={seed.text}
        onChangeText={(text) => onChange(field.key, text)}
        editable={editable}
        placeholder={placeholderOf(field)}
        placeholderTextColor={page.placeholder}
        keyboardAppearance={page.keyboard}
        {...caretOf(page)}
        {...typing}
        accessibilityLabel={fieldLabel(field)}
        accessibilityHint={error}
        testID={testID}
        style={[
          styles.input,
          themed.input,
          typing.multiline && styles.multiline,
          error ? [styles.inputBad, themed.inputBad] : null,
        ]}
      />
      {quick ? (
        <QuickFill
          label={quick}
          field={field.label}
          onPress={fill}
          disabled={!editable}
          testID={testID ? `${testID}-quick` : undefined}
        />
      ) : null}
    </View>
  );
}

/**
 * A place: its words, typed, and "Use current location" under them (the phone's position and its place's words, kept
 * with the coordinates). Typing again after that drops the coordinates: they belonged to the old place.
 */
function PlaceInput({ field, onChange, error, editable = true, testID }: FieldInputProps) {
  const [seed, setSeed] = useState({ n: 0, text: "" });
  const [here, setHere] = useState(false);
  const [typed, setTyped] = useState("");
  const page = useTheme();
  const themed = useThemedStyles(makeThemed);
  return (
    <View style={styles.place}>
      <TextInput
        key={seed.n}
        defaultValue={seed.text}
        onChangeText={(text) => {
          setTyped(text);
          setHere(false);
          onChange(field.key, text);
        }}
        editable={editable}
        placeholder={here ? "Current location (add a name)" : field.description || "Where, e.g. KLCC Park"}
        placeholderTextColor={page.placeholder}
        keyboardAppearance={page.keyboard}
        {...caretOf(page)}
        {...typingProps(field.type)}
        accessibilityLabel={fieldLabel(field)}
        accessibilityHint={error}
        testID={testID}
        style={[styles.input, themed.input, error ? [styles.inputBad, themed.inputBad] : null]}
      />
      <UseLocation
        typed={typed}
        disabled={!editable}
        onPlace={(place) => {
          // The words shown are the place's own now, not typed: another tap takes the next place's words (web rule).
          setTyped("");
          // A place with no name shows no coordinates to edit: the box is empty and says it is the current location.
          setHere(isUnnamedHere(place));
          setSeed((s) => ({ n: s.n + 1, text: placeInputText(place) }));
          onChange(field.key, place);
        }}
        onClear={
          here
            ? () => {
                setHere(false);
                setSeed((s) => ({ n: s.n + 1, text: "" }));
                onChange(field.key, undefined);
              }
            : undefined
        }
        testID={testID ? `${testID}-locate` : undefined}
      />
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
    ) : field.type === "location" ? (
      <PlaceInput {...props} editable={editable} />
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
      ) : field.description &&
        field.type !== "text" &&
        field.type !== "date" &&
        field.type !== "datetime" &&
        field.type !== "location" ? (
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
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.md,
    borderCurve: "continuous",
  },
  multiline: { minHeight: 76, textAlignVertical: "top" },
  inputBad: { borderWidth: 1 },
  switchRow: { flexDirection: "row", alignItems: "center", minHeight: 44, gap: SPACE.sm },
  grow: { flex: 1 },
  place: { gap: SPACE.xs },
});

// The box's colours in the app's scheme (Settings › Appearance): the page with its strong hairline and ink, red when
// the field is wrong.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    input: { color: t.ink.ink, backgroundColor: t.ink.bg, borderColor: t.ink.lineStrong },
    inputBad: { borderColor: t.ink.bad },
  });
