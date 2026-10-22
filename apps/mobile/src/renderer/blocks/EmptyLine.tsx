// The one empty state every widget block draws in place of its visual: a quiet grey line, no fake bars or rows.
import { StyleSheet } from "react-native";

import { Text } from "@/ui/Text";
import { GLANCE_TEXT, SPACE } from "@/ui/tokens";

export const EMPTY_TEXT = "Nothing yet";

export function EmptyLine({ text = EMPTY_TEXT, testID }: { text?: string; testID?: string }) {
  return (
    <Text tone="ink3" style={[GLANCE_TEXT.line, styles.line]} testID={testID ?? "empty-line"}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({ line: { paddingVertical: SPACE.xs } });
