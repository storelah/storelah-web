import { Redirect } from "expo-router";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { useSession } from "@/lib/auth/session";
import { Banner } from "@/ui/Banner";
import { Text } from "@/ui/Text";
import { COLORS, SPACE } from "@/ui/tokens";

// The entry route: sends each session state to its screen. The tab shell (T23) takes over "ready" and "readOnly".
export default function Home() {
  const { state, error, refetch } = useSession();

  if (state === "signedOut") return <Redirect href="/sign-in" />;
  if (state === "needsCode") return <Redirect href="/invite" />;
  if (state === "needsConsent") return <Redirect href="/consent" />;

  if (state === "loading") {
    return (
      <View style={styles.screen}>
        {error ? (
          <Banner
            tone="warn"
            title="Can't reach Storelah"
            message="Check your connection, then try again."
            action={{ label: "Try Again", onPress: refetch }}
          />
        ) : (
          <ActivityIndicator accessibilityLabel="Loading" color={COLORS.ink2} />
        )}
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <Text variant="title">Storelah</Text>
      {state === "readOnly" ? (
        <Banner title="Read-only" message="You can look around, but changes are turned off for this account." />
      ) : (
        <Text tone="ink2">The native app is on its way.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: SPACE.sm,
    padding: SPACE.lg,
    backgroundColor: COLORS.bg,
  },
});
