import { ScrollView, StyleSheet } from "react-native";

import { useFloatingTabBarInset } from "@/features/shell/FloatingTabBar";
import { ReadOnlyNotice } from "@/features/shell/ReadOnlyNotice";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

// Placeholder until T26 builds the Logs screen. Keep the tab-bar inset and the read-only notice when replacing it.
export default function LogsScreen() {
  const tabBarInset = useFloatingTabBarInset();
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[styles.content, { paddingBottom: tabBarInset }]}
      scrollIndicatorInsets={{ bottom: tabBarInset }}
    >
      <ReadOnlyNotice />
      <Text tone="ink2">Logs are on their way.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: SPACE.md, gap: SPACE.md },
});
