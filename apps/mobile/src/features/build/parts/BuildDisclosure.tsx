// The line under the builder's output saying AI made it (04-DESIGN-SYSTEM.md, Accessibility: AI disclosure on build
// output), in the shared wording (packages/shared/src/build/disclosure.ts). Plain caption text, outside any bubble, read
// by VoiceOver in turn with the card it sits under.
import { StyleSheet } from "react-native";

import { BUILD_AI_DISCLOSURE } from "@storelah/shared/build/disclosure";

import { Text } from "@/ui/Text";

export function BuildDisclosure() {
  return (
    <Text variant="caption" tone="ink3" allowFontScaling style={styles.line} testID="build-ai-disclosure">
      {BUILD_AI_DISCLOSURE}
    </Text>
  );
}

const styles = StyleSheet.create({
  line: { paddingHorizontal: 2 },
});
