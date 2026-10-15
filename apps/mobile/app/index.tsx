import { Redirect } from "expo-router";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { useSession } from "@/lib/auth/session";
import { Banner } from "@/ui/Banner";
import { COLORS, SPACE } from "@/ui/tokens";

// The entry route: sends each session state to its screen; "ready" and "readOnly" go to the tab shell.
export default function Home() {
  const { state, error, refetch } = useSession();

  if (state === "signedOut") return <Redirect href="/sign-in" />;
  if (state === "needsCode") return <Redirect href="/invite" />;
  if (state === "needsConsent") return <Redirect href="/consent" />;
  if (state === "ready" || state === "readOnly") return <Redirect href="/apps" />;

  // "loading": a spinner, or a retry when /api/me cannot be reached.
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
