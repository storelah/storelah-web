// How Storelah works, in four steps (web auth/Onboarding.tsx). Shown once per device; Skip ends it at any step.
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/ui/Button";
import { FADE_IN } from "@/ui/motion";
import { Text } from "@/ui/Text";
import { COLORS, SPACE } from "@/ui/tokens";

import { StepArt } from "./StepArt";

export const STEPS = [
  "Pick a template, say how you use it",
  "Select your built app",
  "Speak to your app",
  "Improve your app",
] as const;

export function Onboarding({ onDone }: { onDone: () => void }) {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const last = step === STEPS.length - 1;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + SPACE.sm, paddingBottom: insets.bottom + SPACE.md }]}>
      <View style={styles.top}>
        <Button label="Skip" variant="ghost" onPress={onDone} />
      </View>
      {/* Explanation: each step fades in so the change of drawing reads as a new step. */}
      <Animated.View key={step} entering={FADE_IN} style={styles.body}>
        <StepArt step={step + 1} />
        <Text variant="caption" tone="ink3">{`Step ${step + 1} of ${STEPS.length}`}</Text>
        <Text variant="title">{STEPS[step]}</Text>
      </Animated.View>
      <View style={styles.actions}>
        {step > 0 ? (
          <Button label="Back" variant="secondary" onPress={() => setStep(step - 1)} style={styles.action} />
        ) : null}
        <Button
          label={last ? "Get Started" : "Next"}
          onPress={last ? onDone : () => setStep(step + 1)}
          style={styles.action}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: SPACE.lg, backgroundColor: COLORS.bg },
  top: { alignItems: "flex-end" },
  body: { flex: 1, justifyContent: "center", gap: SPACE.sm },
  actions: { flexDirection: "row", gap: SPACE.sm },
  action: { flex: 1 },
});
