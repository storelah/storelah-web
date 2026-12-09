// A note's editor (board round 97 rtMount: founder, "use a library where they can format underline, italic, bullet
// points, bold and basic stuff"): react-native-enriched-html's native input, its words in the note's own type, and while
// it's being typed in the format bar under it, Bold, Italic, Underline and Bullet list as the board's grey round buttons
// (a format under the caret reads pressed: a deeper grey, the icon in ink). Typing "- " at a line's start makes a bullet,
// "1. " a number. The note is kept as its readable text (@storelah/shared/notes/rich): the editor's HTML is turned
// into it on every change. The 400 counts the words, not the marks (noteLen): a change past it is taken back, as the
// board's editor refuses it, unless the note was already longer (filled in from what was said), so nothing is cut.
import { useEffect, useRef, useState } from "react";
import { Keyboard, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import {
  EnrichedTextInput,
  type EnrichedInputStyle,
  type EnrichedTextInputInstance,
  type OnChangeStateEvent,
} from "react-native-enriched-html";
import { KeyboardController } from "react-native-keyboard-controller";

import { mixHex } from "@storelah/shared/theme/chart";
import { MAX_FIELD_TEXT } from "@storelah/shared/registry/fields";
import { enrichedToNote, noteLen, noteToEnriched } from "@storelah/shared/notes/rich";

import { BoldGlyph, BulletListGlyph, ItalicGlyph, UnderlineGlyph } from "@/renderer/tree/icons";

import { PressableScale } from "./Pressable";
import { NOTE_LIST } from "./NoteText";
import { caretOf, useTheme, useThemedStyles, type ThemeLook } from "./tokens";

/**
 * The format bar (`.rt-bar`): 36 round buttons 8 apart, 10 under the note and 4 over what follows (PressableScale gives
 * each the 44 the board's `::after { inset: -4px }` does).
 */
export const FORMAT_BAR = { size: 36, gap: 8, top: 10, bottom: 4, glyph: 18 } as const;

/**
 * Puts the keyboard away whatever has it. React Native's Keyboard.dismiss() reaches its own TextInputs only; the note's
 * editor is a native view of its own, so the keyboard controller asks the system too.
 */
export function putKeyboardAway(): void {
  Keyboard.dismiss();
  void KeyboardController.dismiss();
}

type Format = "bold" | "italic" | "underline" | "unorderedList";
const BUTTONS: { key: Format; label: string; Glyph: typeof BoldGlyph }[] = [
  { key: "bold", label: "Bold", Glyph: BoldGlyph },
  { key: "italic", label: "Italic", Glyph: ItalicGlyph },
  { key: "underline", label: "Underline", Glyph: UnderlineGlyph },
  { key: "unorderedList", label: "Bullet list", Glyph: BulletListGlyph },
];

/** The board's four formats as the editor commands them. */
const TOGGLE: Record<Format, (e: EnrichedTextInputInstance) => void> = {
  bold: (e) => e.toggleBold(),
  italic: (e) => e.toggleItalic(),
  underline: (e) => e.toggleUnderline(),
  unorderedList: (e) => e.toggleUnorderedList(),
};

const NONE: Record<Format, boolean> = { bold: false, italic: false, underline: false, unorderedList: false };

/** The bar's four buttons, each pressed while its format is on under the caret. */
function FormatBar({
  on,
  onPress,
  testID,
}: {
  on: Record<Format, boolean>;
  onPress: (key: Format) => void;
  testID: string;
}) {
  const theme = useTheme();
  const themed = useThemedStyles(makeThemed);
  return (
    <View
      style={styles.bar}
      accessibilityRole="toolbar"
      accessibilityLabel="Format the note"
      testID={`${testID}-format`}
    >
      {BUTTONS.map(({ key, label, Glyph }) => (
        <PressableScale
          key={key}
          onPress={() => onPress(key)}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ selected: on[key] }}
          style={[styles.button, on[key] ? themed.pressed : themed.button]}
          testID={`${testID}-format-${key}`}
        >
          <Glyph size={FORMAT_BAR.glyph} color={on[key] ? theme.ink.ink : theme.ink.ink2} />
        </PressableScale>
      ))}
    </View>
  );
}

export function NoteEditor({
  value,
  onChange,
  max,
  placeholder,
  accessibilityLabel,
  style,
  containerStyle,
  grows = true,
  onFocus,
  onBlur,
  testID,
}: {
  /** The note's text, marks and all. */
  value: string;
  onChange: (note: string) => void;
  /** The most words it takes (the templates' 400), counted without the marks. */
  max: number;
  placeholder?: string;
  accessibilityLabel: string;
  /** The input's own look: its type, colour, padding and, for a field, its fill. */
  style: EnrichedInputStyle;
  containerStyle?: StyleProp<ViewStyle>;
  /** Grows with its lines (the in-place editor, inside its card's scroll); else it scrolls past its height. */
  grows?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  testID: string;
}) {
  const theme = useTheme();
  const editor = useRef<EnrichedTextInputInstance>(null);
  // The note as last taken from the editor or given to it, and where the caret was then (in the editor's words, so at
  // the end of the words without their marks): a change past the limit goes back to them.
  const kept = useRef({ note: value, start: noteLen(value), end: noteLen(value) });
  const caret = useRef({ start: noteLen(value), end: noteLen(value) });
  const [initial] = useState(() => noteToEnriched(value));
  const [focused, setFocused] = useState(false);
  const [on, setOn] = useState(NONE);

  // A note changed from outside (a change said by voice, the form put back): the uncontrolled editor is given it.
  useEffect(() => {
    if (value === kept.current.note) return;
    kept.current = { note: value, start: noteLen(value), end: noteLen(value) };
    editor.current?.setValue(noteToEnriched(value));
  }, [value]);

  const take = (html: string) => {
    const note = enrichedToNote(html);
    const was = kept.current.note;
    // The editor reading a note back its own way ("* " bullets as "- ", no trailing space) is no change of the person's.
    if (note === was || note === enrichedToNote(noteToEnriched(was))) return;
    const tooLong = noteLen(note) > max && noteLen(note) > noteLen(was);
    const tooBig = note.length > MAX_FIELD_TEXT && note.length > was.length;
    if (tooLong || tooBig) {
      const { start, end } = kept.current;
      editor.current?.setValue(noteToEnriched(was));
      editor.current?.setSelection(start, end);
      return;
    }
    kept.current = { note, ...caret.current };
    onChange(note);
  };

  return (
    <View style={containerStyle}>
      <EnrichedTextInput
        ref={editor}
        defaultValue={initial}
        placeholder={placeholder}
        placeholderTextColor={theme.placeholder}
        {...caretOf(theme)}
        autoCapitalize="sentences"
        // A note's text has no mark for a link or a mention: they stay words.
        linkRegex={null}
        mentionIndicators={[]}
        textShortcuts={[
          { trigger: "- ", style: "unordered_list" },
          { trigger: "1. ", style: "ordered_list" },
        ]}
        // `.sv-note li::marker { color: var(--ink-3) }`, the list's 24 in.
        htmlStyle={{
          // The bullet a third of the type, as a browser's disc.
          ul: { bulletColor: theme.secondaryText, bulletSize: 6, marginLeft: NOTE_LIST.indent - 12, gapWidth: 12 },
          ol: { markerColor: theme.secondaryText, marginLeft: NOTE_LIST.indent - 12, gapWidth: 12 },
        }}
        scrollEnabled={!grows}
        style={style}
        onChangeHtml={({ nativeEvent: { value: html } }) => take(html)}
        onChangeSelection={(e) => {
          caret.current = { start: e.nativeEvent.start, end: e.nativeEvent.end };
        }}
        onChangeState={(e: { nativeEvent: OnChangeStateEvent }) => {
          const s = e.nativeEvent;
          setOn({
            bold: s.bold.isActive,
            italic: s.italic.isActive,
            underline: s.underline.isActive,
            unorderedList: s.unorderedList.isActive,
          });
        }}
        onFocus={() => {
          setFocused(true);
          onFocus?.();
        }}
        onBlur={() => {
          setFocused(false);
          onBlur?.();
        }}
        accessibilityLabel={accessibilityLabel}
        testID={testID}
      />
      {focused ? (
        <FormatBar
          on={on}
          onPress={(key) => {
            if (editor.current) TOGGLE[key](editor.current);
          }}
          testID={testID}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: FORMAT_BAR.gap,
    marginTop: FORMAT_BAR.top,
    marginBottom: FORMAT_BAR.bottom,
  },
  button: {
    width: FORMAT_BAR.size,
    height: FORMAT_BAR.size,
    borderRadius: FORMAT_BAR.size / 2,
    alignItems: "center",
    justifyContent: "center",
  },
});

/** `.rt-bar button`: the soft grey (`--surface-2`); pressed, the ink 16 % into the surface. */
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    button: { backgroundColor: t.ink.surface2 },
    pressed: { backgroundColor: mixHex(t.ink.ink, t.ink.surface, 0.16) },
  });
