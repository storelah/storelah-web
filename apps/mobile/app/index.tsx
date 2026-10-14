import { StyleSheet, Text, View } from "react-native";

// Placeholder home. T22 replaces it with the redirect by session state.
export default function Home() {
  return (
    <View style={styles.screen}>
      <Text accessibilityRole="header" style={styles.title}>
        Storelah
      </Text>
      <Text style={styles.body}>The native app is on its way.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
  title: { fontSize: 28, fontWeight: "600" },
  body: { fontSize: 16 },
});
