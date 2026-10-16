// The Build prompt (web BuildPrompt.tsx's form): the picked template as a chip (✕ un-picks it while the conversation
// has not started), a text box that grows from two lines to about seven and then scrolls, the model picker, and the
// round send button. It sits on the keyboard (Build pins it there). Sending needs a word; the chat that sends it is
// handed in as `onSend` by the screen that holds the conversation, and the button stays off without one.
import { useState, type Ref } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import { MAX_CHAT_MESSAGE_CHARS } from "@storelah/shared/ai/prompt-limits";

import { AppIcon } from "@/features/apps/AppIcon";
import type { TemplateChoice } from "@/store/build-pick";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, PLACEHOLDER, RADII, SPACE, TYPE, useAppTheme } from "@/ui/tokens";

import { ModelPickerButton } from "./ModelPicker";

const LINE = 22;
const MIN_HEIGHT = LINE * 2 + SPACE.sm * 2;
const MAX_HEIGHT = LINE * 7 + SPACE.sm * 2;

/** What a send carries: the words, trimmed. Empty or whitespace sends nothing. */
export function sendable(text: string): string | null {
  const words = text.trim();
  return words ? words : null;
}

export type PromptProps = {
  picked: TemplateChoice | null;
  /** Un-picks the template; absent once the conversation has started (the chip then stays put). */
  onUnpick?: () => void;
  /** Sends the words (the chat); without it the send button stays off. */
  onSend?: (text: string) => void;
  /** A reply is running: the send button shows a stop square and takes no new words. */
  busy?: boolean;
  /** Stops the running reply: the stop square then presses. */
  onStop?: () => void;
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  /** The text box, for the screen to give it the keyboard (Build does once its sheets close). */
  inputRef?: Ref<TextInput>;
};

export function Prompt({
  picked,
  onUnpick,
  onSend,
  busy = false,
  onStop,
  placeholder = "How will you use it?",
  autoFocus = false,
  disabled = false,
  inputRef,
}: PromptProps) {
  const theme = useAppTheme();
  const [text, setText] = useState("");
  const words = sendable(text);
  const canSend = !!onSend && !!words && !busy && !disabled;
  const canStop = busy && !!onStop;

  function send() {
    if (!canSend || !words) return;
    onSend?.(words);
    setText("");
  }

  return (
    <View testID="build-prompt" style={styles.root}>
      {picked ? (
        <View style={styles.chipRow}>
          <View style={styles.chip} testID="build-prompt-template">
            <AppIcon app={picked} size={20} />
            <Text variant="label" numberOfLines={1} style={styles.chipName}>
              {picked.name}
            </Text>
            {onUnpick ? (
              <PressableScale
                onPress={onUnpick}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={`Remove the template ${picked.name}`}
                testID="build-prompt-unpick"
                style={styles.unpick}
              >
                <Icon name="close" size={14} tone="ink3" strokeWidth={2} />
              </PressableScale>
            ) : null}
          </View>
        </View>
      ) : null}
      <TextInput
        ref={inputRef}
        value={text}
        onChangeText={setText}
        multiline
        autoFocus={autoFocus}
        editable={!disabled}
        maxLength={MAX_CHAT_MESSAGE_CHARS}
        placeholder={placeholder}
        placeholderTextColor={PLACEHOLDER}
        accessibilityLabel="How you'll use the template"
        selectionColor={theme.accent}
        textAlignVertical="top"
        testID="build-prompt-input"
        style={styles.input}
      />
      <View style={styles.bar}>
        <View style={styles.model}>
          <ModelPickerButton disabled={disabled} />
        </View>
        <PressableScale
          onPress={canStop ? () => onStop?.() : send}
          disabled={!canSend && !canStop}
          accessibilityRole="button"
          accessibilityLabel={canStop ? "Stop" : busy ? "Replying" : "Send"}
          accessibilityState={{ disabled: !canSend && !canStop, busy }}
          haptic="light"
          testID="build-prompt-send"
          style={[styles.send, { backgroundColor: canSend ? theme.data : COLORS.surface2 }]}
        >
          {busy ? (
            <View style={[styles.stop, { backgroundColor: COLORS.ink3 }]} />
          ) : (
            <Icon name="arrowUp" size={20} strokeWidth={2} tone={canSend ? "onStrong" : "ink3"} />
          )}
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: COLORS.bg,
    borderRadius: RADII.xl,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.lineStrong,
    boxShadow: "0 8px 24px -12px rgba(0, 0, 0, 0.18)",
  },
  chipRow: { flexDirection: "row", paddingTop: SPACE.sm + 4, paddingHorizontal: SPACE.sm + 4 },
  chip: {
    maxWidth: "100%",
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm,
    paddingLeft: SPACE.sm,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
  },
  chipName: { flexShrink: 1, paddingRight: SPACE.xs },
  unpick: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  input: {
    minHeight: MIN_HEIGHT,
    maxHeight: MAX_HEIGHT,
    paddingHorizontal: SPACE.md,
    paddingTop: SPACE.sm + 2,
    paddingBottom: SPACE.sm,
    fontFamily: FONTS.regular,
    fontSize: TYPE.lg,
    lineHeight: LINE,
    color: COLORS.ink,
  },
  bar: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, padding: SPACE.sm, paddingTop: 0 },
  model: { flex: 1, minWidth: 0, alignItems: "flex-start" },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  stop: { width: 12, height: 12, borderRadius: 3 },
});
