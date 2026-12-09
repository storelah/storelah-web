// Jest mock for react-native-enriched-html (native, New Architecture only): EnrichedTextInput as a plain TextInput that
// holds the note's text (marks and all), so a test reads `props.value` and types with `fireEvent.changeText`. What is
// typed goes out as the editor's HTML (noteToEnriched), and setValue's HTML comes back in as the note (enrichedToNote),
// so a note makes the same round trip it makes on the phone. The format commands flip their style and report it through
// onChangeState, as the editor does for the words under the caret.
import { useImperativeHandle, useRef, useState, type RefObject } from "react";
import { Text, TextInput } from "react-native";

import { enrichedToNote, notePlain, noteToEnriched } from "@storelah/shared/notes/rich";

type Style = "bold" | "italic" | "underline" | "unorderedList" | "orderedList";
const STYLES: Style[] = ["bold", "italic", "underline", "unorderedList", "orderedList"];

const stateOf = (on: Set<Style>) =>
  Object.fromEntries(STYLES.map((k) => [k, { isActive: on.has(k), isConflicting: false, isBlocking: false }]));

/** The commands each mounted editor was given, newest last (a test helper). */
export const __commands: string[] = [];

type Props = {
  ref?: RefObject<unknown>;
  defaultValue?: string;
  onChangeHtml?: (e: { nativeEvent: { value: string } }) => void;
  onChangeText?: (e: { nativeEvent: { value: string } }) => void;
  onChangeState?: (e: { nativeEvent: Record<string, unknown> }) => void;
  onChangeSelection?: (e: { nativeEvent: { start: number; end: number; text: string } }) => void;
  [key: string]: unknown;
};

export function EnrichedTextInput({
  ref,
  defaultValue,
  onChangeHtml,
  onChangeText,
  onChangeState,
  onChangeSelection,
  htmlStyle: _htmlStyle,
  textShortcuts: _textShortcuts,
  linkRegex: _linkRegex,
  mentionIndicators: _mentionIndicators,
  useHtmlNormalizer: _useHtmlNormalizer,
  ...rest
}: Props) {
  const [text, setText] = useState(() => enrichedToNote(defaultValue ?? ""));
  const on = useRef(new Set<Style>());
  const input = useRef<TextInput>(null);
  const emit = (next: string) => {
    onChangeHtml?.({ nativeEvent: { value: noteToEnriched(next) } });
    onChangeText?.({ nativeEvent: { value: notePlain(next, true) } });
  };
  const toggle = (k: Style) => () => {
    __commands.push(k);
    if (on.current.has(k)) on.current.delete(k);
    else on.current.add(k);
    onChangeState?.({ nativeEvent: stateOf(on.current) });
  };
  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus(),
    blur: () => input.current?.blur(),
    setValue: (html: string) => {
      __commands.push("setValue");
      const next = enrichedToNote(html);
      setText(next);
      emit(next);
    },
    setSelection: (start: number, end: number) => {
      __commands.push(`setSelection:${start}-${end}`);
    },
    getHTML: async () => noteToEnriched(text),
    toggleBold: toggle("bold"),
    toggleItalic: toggle("italic"),
    toggleUnderline: toggle("underline"),
    toggleUnorderedList: toggle("unorderedList"),
    toggleOrderedList: toggle("orderedList"),
  }));
  return (
    <TextInput
      {...(rest as object)}
      ref={input}
      multiline
      value={text}
      onChangeText={(next) => {
        setText(next);
        emit(next);
        onChangeSelection?.({ nativeEvent: { start: next.length, end: next.length, text: "" } });
      }}
    />
  );
}

export function EnrichedText({ children, ...rest }: { children?: string; [key: string]: unknown }) {
  return <Text {...(rest as object)}>{enrichedToNote(children ?? "")}</Text>;
}
