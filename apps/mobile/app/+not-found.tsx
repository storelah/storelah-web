import { Link, Stack } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

export default function NotFound() {
  return (
    <>
      <Stack.Screen options={{ title: "Not found", headerShown: true, headerBackTitle: "Back" }} />
      <View style={styles.screen}>
        <Text accessibilityRole="header" style={styles.title}>
          This page does not exist.
        </Text>
        <Link href="/" style={styles.link} accessibilityRole="link">
          Go home
        </Link>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  title: { fontSize: 20, fontWeight: "600" },
  link: { fontSize: 16, paddingVertical: 12 },
});
