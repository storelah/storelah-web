import { Stack } from "expo-router";
import { StyleSheet, View } from "react-native";

import { LegendButton } from "@/features/logs/Legend";
import { HEADER_MATERIAL, SettingsButton } from "@/features/shell/headers";
import { COLORS } from "@/ui/tokens";

export default function LogsLayout() {
  return (
    <Stack screenOptions={{ ...HEADER_MATERIAL, contentStyle: { backgroundColor: COLORS.bg } }}>
      <Stack.Screen
        name="index"
        options={{ title: "Logs", headerLargeTitleEnabled: true, headerRight: () => <LogsHeaderButtons /> }}
      />
    </Stack>
  );
}

/** The key to the row icons, then Settings. */
function LogsHeaderButtons() {
  return (
    <View style={styles.buttons}>
      <LegendButton />
      <SettingsButton />
    </View>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: "row", alignItems: "center" },
});
