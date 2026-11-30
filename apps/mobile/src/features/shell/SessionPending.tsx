import { ActivityIndicator, StyleSheet, View } from "react-native";

import { useSession } from "@/lib/auth/session";
import { Banner } from "@/ui/Banner";
import { SPACE, useInk } from "@/ui/tokens";

/**
 * What a gate shows while the session is "loading": a spinner, or a retry when /api/me cannot be reached. The gates
 * render this instead of redirecting, so a cold start on a deep link (storelah://notifications?entry=42) keeps its route and
 * params until /api/me answers.
 */
export function SessionPending() {
  const { error, refetch } = useSession();
  // On the ink's ground (the page's white), so a screen waits on its own ground rather than a flash of another.
  const ink = useInk();
  return (
    <View style={[styles.screen, { backgroundColor: ink.bg }]}>
      {error ? (
        <Banner
          tone="warn"
          title="Can't reach Storelah"
          message="Check your connection, then try again."
          action={{ label: "Try Again", onPress: refetch }}
        />
      ) : (
        <ActivityIndicator accessibilityLabel="Loading" color={ink.ink2} />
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
  },
});
