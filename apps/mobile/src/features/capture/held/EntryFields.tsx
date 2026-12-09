// An entry waiting to be saved, or one already saved (web EntryFields.tsx): a two-column list, one line per column,
// its name in grey on a grey key column and the value in ink beside it, so a phone never scrolls sideways and a long
// value wraps instead of hiding. Values read through the shared formatValue; an empty one reads "Empty" in grey
// italics. With `editable`, a tap on a value turns it into its input (FieldValueInput) until it loses focus or a choice
// is picked. Several entries from one sentence ("nasi lemak and a coffee") are numbered, each removable.
//
// Dates and times are read and written on the app's clock (APP_TZ, as on the web), through the shared clock: its
// formatter is built once and it falls back to the zone's fixed offset on an engine without `formatToParts`.
import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import { APP_TZ, wallTime, zonedInstant } from "@storelah/shared/clock";
import type { FieldLike } from "@storelah/shared/domain/dto";
import { formatValue, localToday } from "@storelah/shared/format";
import { asLocation, hasCoords, isUnnamedHere, placeInputText } from "@storelah/shared/location";

import {
  ChoiceChips,
  QUICK_FILL,
  QuickFill,
  TYPED_FORMAT,
  typingProps,
  UseLocation,
  type ChipChoice,
} from "@/renderer/field-controls";
import { LocationLink } from "@/renderer/LocationLink";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import {
  cardLook,
  caretOf,
  controlInk,
  FONTS,
  onDark,
  RADII,
  SPACE,
  textColor,
  THEME,
  TYPE,
  useAppTheme,
  useInk,
} from "@/ui/tokens";

export type Column = Pick<FieldLike, "key" | "label" | "type" | "options">;
type Row = Record<string, unknown>;

/** Key column width: about the web's 8rem, so labels wrap rather than squeeze the values. */
const KEY_WIDTH = 112;

export function EntryFields({
  fields,
  rows,
  editable,
  onChange,
  testID = "entry-fields",
}: {
  fields: readonly Column[];
  rows: readonly Row[];
  editable: boolean;
  onChange?: (rows: Row[]) => void;
  testID?: string;
}) {
  const several = rows.length > 1;
  const canEdit = editable && !!onChange;
  // The page's white table on a grey key column, or on a dark ground (an entry's detail) its card grey and raised grey.
  const look = cardLook(useInk());
  return (
    <View style={styles.entries} testID={testID}>
      {rows.map((row, n) => (
        <View key={n} style={styles.entry}>
          {several ? (
            <View style={styles.entryHead}>
              <Text variant="caption" tone="ink3">
                Entry {n + 1} of {rows.length}
              </Text>
              {canEdit ? (
                <PressableScale
                  onPress={() => onChange(rows.filter((_, i) => i !== n))}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove entry ${n + 1}`}
                  testID={`${testID}-remove-${n}`}
                  style={styles.remove}
                >
                  <Icon name="close" size={12} tone="ink3" strokeWidth={2} />
                </PressableScale>
              ) : null}
            </View>
          ) : null}
          <View style={[styles.table, { borderColor: look.line }]}>
            {fields.map((f, i) => (
              <View key={f.key} style={[styles.line, i > 0 && [styles.divider, { borderTopColor: look.line }]]}>
                <View style={[styles.keyCell, { backgroundColor: look.inset, borderRightColor: look.line }]}>
                  <Text variant="caption" tone="ink3" style={styles.keyText}>
                    {f.label}
                  </Text>
                </View>
                <View style={[styles.valueCell, { backgroundColor: look.fill }]}>
                  <Value
                    field={f}
                    value={row[f.key]}
                    editable={canEdit}
                    testID={`${testID}-${n}-${f.key}`}
                    onChange={(v) => onChange?.(rows.map((r, j) => (j === n ? { ...r, [f.key]: v } : r)))}
                  />
                </View>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

/** A value as the list shows it; tapped (when editable) it becomes its input until it is done. */
function Value({
  field,
  value,
  editable,
  onChange,
  testID,
}: {
  field: Column;
  value: unknown;
  editable: boolean;
  onChange: (v: unknown) => void;
  testID: string;
}) {
  const [editing, setEditing] = useState(false);
  const text = formatValue(value, field);
  const shown = text ? (
    <Text variant="body" style={styles.valueText}>
      {text}
    </Text>
  ) : (
    <Text variant="body" tone="ink3" style={[styles.valueText, styles.empty]}>
      Empty
    </Text>
  );
  if (!editable) {
    // A saved place opens in Google Maps.
    return field.type === "location" && text ? (
      <LocationLink value={value} textStyle={styles.valueText} testID={`${testID}-map`} />
    ) : (
      shown
    );
  }
  if (!editing) {
    return (
      <PressableScale
        onPress={() => setEditing(true)}
        accessibilityRole="button"
        accessibilityLabel={`${field.label}: ${text || "empty"}`}
        accessibilityHint="Edits this value"
        feedback="opacity"
        testID={testID}
        style={styles.tapValue}
      >
        {shown}
      </PressableScale>
    );
  }
  return (
    <FieldValueInput
      field={field}
      value={value}
      autoFocus
      onChange={onChange}
      onDone={() => setEditing(false)}
      testID={testID}
    />
  );
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * A stored date and time in the standard form (an instant, as the server and zonedInstant write it), which every
 * engine's Date reads alike. Anything else, such as half-typed "2026-10-05 14:0", is text for the input to keep.
 */
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?$/;

/**
 * A date and time as the held input spells it: "YYYY-MM-DD HH:mm" on the app's clock (APP_TZ), not the phone's, so a
 * stored instant reads back as the time typed for it. "" for none; text that is not a date and time stays as it is.
 */
export function appZoneStamp(value: unknown): string {
  if (value == null || value === "") return "";
  const d = value instanceof Date ? value : DATE_TIME.test(String(value)) ? new Date(String(value)) : null;
  if (!d || Number.isNaN(d.getTime())) return String(value);
  const p = wallTime(d, APP_TZ);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}`;
}

/**
 * What a typed value is stored as (web FieldInput): empty is null; a date and time typed in the app's time zone is its
 * ISO instant (kept as typed until it reads as one, so the server can say what is wrong with it); anything else is the
 * text as typed (numbers too: the server coerces them, as it does the web's).
 */
export function storedValue(field: Pick<Column, "type">, text: string): unknown {
  const t = text.trim();
  if (t === "") return null;
  if (field.type === "datetime") return zonedInstant(APP_TZ, t.replace(" ", "T")) ?? t;
  // A place typed in words: the server stores it as { label } (new words drop the old place's coordinates).
  return text;
}

/** The text a stored value is edited as. */
function editText(field: Pick<Column, "type">, value: unknown): string {
  if (value == null) return "";
  // A place with no name shows no coordinates to edit (placeInputText): the input says "Current location" instead.
  if (field.type === "location") return placeInputText(value);
  return field.type === "datetime" ? appZoneStamp(value) : String(value);
}

const YES_NO: readonly ChipChoice<boolean>[] = [
  { value: true, label: "Yes" },
  { value: false, label: "No" },
];

/**
 * The input for one value, by its column's type: choices (and Yes/No) as chips, a tap on the chosen one empties it;
 * a decimal keypad for an amount; a date ("Today") and a date and time ("Now") on the app's clock; else text.
 * `onDone` runs once a choice is picked or the text loses focus.
 */
export function FieldValueInput({
  field,
  value,
  onChange,
  onDone,
  autoFocus,
  testID,
}: {
  field: Column;
  value: unknown;
  onChange: (v: unknown) => void;
  onDone?: () => void;
  autoFocus?: boolean;
  testID?: string;
}) {
  // Controlled, unlike the form's uncontrolled input: one value can be edited in two places at once (a missing detail
  // is also a row under "What will be saved"), and a quick fill writes into the text in place rather than remounting a
  // focused input. `stored` is what this input last stored: a value from elsewhere replaces the text, the one it just
  // stored leaves half-typed text be ("2026-10-05 14:0" is stored as typed). Typing parses once, in `write`.
  const [draft, setDraft] = useState(() => ({ text: editText(field, value), stored: value }));
  if (!Object.is(value, draft.stored)) setDraft({ text: editText(field, value), stored: value });
  // The page's grey well on the held sheet's white; on a dark ground (an entry's detail) the raised grey and white ink.
  const ink = useInk();
  const n = controlInk(ink);
  const dark = onDark(ink);
  const theme = useAppTheme();

  if (field.type === "select" || field.type === "boolean") {
    const choices: readonly ChipChoice<string | boolean>[] =
      field.type === "boolean" ? YES_NO : (field.options.choices ?? []);
    return (
      <ChoiceChips
        label={field.label}
        choices={choices}
        value={value}
        onPick={(next) => {
          onChange(next);
          onDone?.();
        }}
        style={styles.chips}
        testID={testID}
      />
    );
  }

  const write = (text: string) => {
    const stored = storedValue(field, text);
    setDraft({ text, stored });
    onChange(stored);
  };
  const quick = QUICK_FILL[field.type];
  const typing = typingProps(field.type);
  const input = (
    <View style={styles.inputRow}>
      <TextInput
        value={draft.text}
        onChangeText={write}
        onBlur={onDone}
        autoFocus={autoFocus}
        placeholder={
          field.type === "location" && isUnnamedHere(draft.stored)
            ? "Current location (add a name)"
            : TYPED_FORMAT[field.type]
        }
        // ink3 as words on this ground: the page's placeholder grey in either scheme, the band's own on an entry's detail.
        placeholderTextColor={textColor("ink3", theme, n)}
        keyboardAppearance={dark ? "dark" : "default"}
        {...caretOf(dark ? THEME.dark : THEME.light)}
        {...typing}
        accessibilityLabel={field.label}
        testID={testID ? `${testID}-input` : undefined}
        style={[
          styles.input,
          { color: n.ink, backgroundColor: dark ? n.surface2 : n.surface },
          typing.multiline && styles.multiline,
        ]}
      />
      {quick ? (
        <QuickFill
          label={quick}
          field={field.label}
          onPress={() => write(field.type === "date" ? localToday() : appZoneStamp(new Date()))}
          testID={testID ? `${testID}-quick` : undefined}
        />
      ) : null}
    </View>
  );
  if (field.type !== "location") return input;
  return (
    <View style={styles.place}>
      {input}
      <UseLocation
        // Typed words name the place only while the value has no coordinates (web LocationInput): after a tap, the
        // words are that place's, and the next tap takes its own.
        typed={hasCoords(asLocation(draft.stored)) ? null : draft.text}
        onPlace={(place) => {
          // Never the coordinates as editable text (placeInputText is "" for a place with no name): words typed onto
          // them would make a place of numbers with no coordinates left.
          setDraft({ text: placeInputText(place), stored: place });
          onChange(place);
          onDone?.();
        }}
        onClear={
          isUnnamedHere(draft.stored)
            ? () => {
                setDraft({ text: "", stored: null });
                onChange(null);
              }
            : undefined
        }
        testID={testID ? `${testID}-locate` : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  entries: { gap: SPACE.md },
  entry: { gap: SPACE.sm },
  entryHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACE.xs,
  },
  remove: { width: 24, height: 24, alignItems: "center", justifyContent: "center" },
  table: {
    overflow: "hidden",
    borderRadius: RADII.md,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
  },
  line: { flexDirection: "row", alignItems: "stretch" },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  keyCell: {
    width: KEY_WIDTH,
    paddingHorizontal: SPACE.md - 4,
    paddingVertical: SPACE.sm + 4,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  keyText: { fontSize: TYPE.md, lineHeight: 20 },
  valueCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: SPACE.md - 4,
    paddingVertical: SPACE.sm,
    justifyContent: "center",
  },
  valueText: { fontSize: TYPE.md, lineHeight: 20 },
  empty: { fontStyle: "italic" },
  tapValue: { minHeight: 28, justifyContent: "center", paddingVertical: SPACE.xs },
  inputRow: { flexDirection: "row", alignItems: "center", gap: SPACE.sm },
  input: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: SPACE.sm + 2,
    paddingVertical: SPACE.sm,
    fontFamily: FONTS.regular,
    fontSize: TYPE.lg,
    borderRadius: RADII.sm,
    borderCurve: "continuous",
  },
  multiline: { minHeight: 64, textAlignVertical: "top" },
  chips: { paddingVertical: SPACE.xs },
  place: { gap: SPACE.xs },
});
