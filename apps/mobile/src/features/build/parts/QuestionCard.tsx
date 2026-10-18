// The builder's question (the ask_preference tool; web BuildChat.tsx QuestionCard): its options as rows, plus
// "Something else" with a field for the person's own words. One answer: a tap on an option is the answer and goes at
// once. Several: tap any, then Continue. The answer (shared questionAnswer) becomes the tool's output, and the chat
// sends the reply on by itself (chat.tsx, sendAutomaticallyWhen). Once answered the card stays, closed, as a record of
// what was chosen (shared givenAnswer).
import { useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import Animated from "react-native-reanimated";

import { MAX_CHAT_ANSWER_CHARS } from "@storelah/shared/ai/prompt-limits";
import { givenAnswer, OTHER, OTHER_LABEL, questionAnswer } from "@storelah/shared/build/question";

import { Button } from "@/ui/Button";
import { Icon } from "@/ui/Icon";
import { FADE_IN } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, PLACEHOLDER, RADII, SPACE, TYPE, useAppTheme } from "@/ui/tokens";

/** The round (one answer) or square (several) mark in front of a row; filled with the accent when on. */
function Mark({ on, multiple }: { on: boolean; multiple: boolean }) {
  const theme = useAppTheme();
  return (
    <View
      style={[
        styles.mark,
        multiple ? styles.square : styles.round,
        on ? { backgroundColor: theme.accent, borderColor: theme.accent } : null,
      ]}
    >
      {on ? (
        multiple ? (
          <Icon name="check" size={12} tone="accentInk" strokeWidth={2.5} />
        ) : (
          <View style={[styles.dot, { backgroundColor: theme.accentInk }]} />
        )
      ) : null}
    </View>
  );
}

function Row({
  label,
  on,
  open,
  multiple,
  onPress,
  testID,
}: {
  label: string;
  on: boolean;
  open: boolean;
  multiple: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={!open}
      haptic="selection"
      accessibilityRole={multiple ? "checkbox" : "radio"}
      accessibilityState={{ checked: on, disabled: !open }}
      accessibilityLabel={label}
      style={[styles.row, on ? styles.rowOn : null]}
      testID={testID}
    >
      <Mark on={on} multiple={multiple} />
      <Text variant="body" tone={open || on ? "ink" : "ink3"} style={styles.grow}>
        {label}
      </Text>
    </PressableScale>
  );
}

export function QuestionCard({
  question,
  options,
  multiple,
  answer,
  open,
  onAnswer,
}: {
  question: string;
  options: string[];
  multiple: boolean;
  /** The answer already given, when the card is closed. */
  answer: string | null;
  /** Whether it can still be answered: the builder's last message, waiting on it. */
  open: boolean;
  onAnswer: (text: string) => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const otherOn = picked.includes(OTHER);
  const reply = questionAnswer(picked, typed);
  const given = givenAnswer(answer, options);

  function tap(value: string) {
    if (!open) return;
    if (!multiple && value !== OTHER) return onAnswer(value);
    setPicked((now) => (multiple ? (now.includes(value) ? now.filter((v) => v !== value) : [...now, value]) : [value]));
  }
  const send = () => {
    if (reply) onAnswer(reply);
  };

  const isOn = (value: string) => (open ? picked.includes(value) : given.chosen.includes(value));
  const otherShown = open ? otherOn : !!given.typed;
  return (
    <View style={styles.card} testID="build-part-question">
      <View style={styles.head}>
        <Text variant="body" accessibilityRole="header">
          {question}
        </Text>
        <Text variant="caption" tone="ink3">
          {multiple ? "Choose any that apply" : "Choose one"}
        </Text>
      </View>
      <View style={styles.rows} accessibilityRole={multiple ? undefined : "radiogroup"} accessibilityLabel={question}>
        {options.map((o, i) => (
          <Row
            key={o}
            label={o}
            on={isOn(o)}
            open={open}
            multiple={multiple}
            onPress={() => tap(o)}
            testID={open ? `question-option-${i}` : undefined}
          />
        ))}
        <Row
          label={!open && given.typed ? `${OTHER_LABEL}: ${given.typed}` : OTHER_LABEL}
          on={otherShown}
          open={open}
          multiple={multiple}
          onPress={() => tap(OTHER)}
          testID="question-other"
        />
        {open && otherOn ? (
          <Animated.View entering={FADE_IN}>
            <TextInput
              autoFocus
              value={typed}
              onChangeText={setTyped}
              placeholder="Type your answer"
              placeholderTextColor={PLACEHOLDER}
              accessibilityLabel="Your own answer"
              returnKeyType="send"
              submitBehavior="blurAndSubmit"
              onSubmitEditing={send}
              maxLength={MAX_CHAT_ANSWER_CHARS}
              style={styles.input}
              testID="question-other-input"
            />
          </Animated.View>
        ) : null}
      </View>
      {open && (multiple || otherOn) ? (
        <Button label="Continue" disabled={!reply} onPress={send} style={styles.continue} testID="question-continue" />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: SPACE.md,
    padding: SPACE.md,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
  head: { gap: 2 },
  rows: { gap: 6 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.sm + SPACE.xs,
    minHeight: 44,
    paddingHorizontal: SPACE.sm + 6,
    paddingVertical: SPACE.sm + 2,
    borderRadius: RADII.md,
    borderCurve: "continuous",
    backgroundColor: COLORS.bg,
  },
  rowOn: { backgroundColor: COLORS.surface2 },
  grow: { flex: 1, minWidth: 0 },
  mark: {
    width: 18,
    height: 18,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.bg,
  },
  round: { borderRadius: 9 },
  square: { borderRadius: 5, borderCurve: "continuous" },
  dot: { width: 6, height: 6, borderRadius: 3 },
  input: {
    minHeight: 44,
    paddingHorizontal: SPACE.sm + 6,
    paddingVertical: SPACE.sm + 2,
    borderRadius: RADII.md,
    borderCurve: "continuous",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.lineStrong,
    backgroundColor: COLORS.bg,
    color: COLORS.ink,
    fontFamily: FONTS.regular,
    fontSize: TYPE.lg,
  },
  continue: { alignSelf: "flex-end" },
});
