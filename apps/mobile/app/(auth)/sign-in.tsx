import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { qk } from "@/lib/api/queries/keys";
import { authClient } from "@/lib/auth/client";
import { openPrivacyPolicy } from "@/lib/auth/privacy";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { COLORS, SPACE } from "@/ui/tokens";

const FAILED = "Google sign-in didn't finish. Try again.";

export default function SignIn() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signInWithGoogle() {
    setBusy(true);
    setError(null);
    try {
      // Opens the system browser; resolves after it returns to storelah:// with the session cookie stored.
      const res = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
      if (res.error) throw new Error(res.error.message || FAILED);
      await queryClient.invalidateQueries({ queryKey: qk.me });
      // Closing the browser without signing in leaves the user here, with nothing to report.
      if (queryClient.getQueryState(qk.me)?.status === "success") router.replace("/");
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : FAILED);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.hero}>
        <Text variant="title">Storelah</Text>
        <Text tone="ink2">Say what happened. Storelah files it into your apps.</Text>
      </View>
      <View style={styles.actions}>
        {error ? <Banner tone="bad" title="Couldn't sign in" message={error} /> : null}
        <Button label="Continue with Google" onPress={signInWithGoogle} loading={busy} testID="google-sign-in" />
        <Button label="Privacy Policy" variant="ghost" onPress={openPrivacyPolicy} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: SPACE.lg, justifyContent: "space-between", backgroundColor: COLORS.bg },
  hero: { flex: 1, justifyContent: "center", gap: SPACE.sm },
  actions: { gap: SPACE.sm },
});
