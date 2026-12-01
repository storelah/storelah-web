import { useQueryClient } from "@tanstack/react-query";
import * as AppleAuthentication from "expo-apple-authentication";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { qk } from "@/lib/api/queries/keys";
import { APPLE_FAILED, signInWithApple, useAppleSignInAvailable } from "@/lib/auth/apple";
import { authClient } from "@/lib/auth/client";
import { openPrivacyPolicy } from "@/lib/auth/privacy";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { RADII, SPACE, useTheme } from "@/ui/tokens";

const FAILED = "Google sign-in didn't finish. Try again.";

type Provider = "google" | "apple";

export default function SignIn() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const appleAvailable = useAppleSignInAvailable();
  const theme = useTheme();
  const [busy, setBusy] = useState<Provider | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(provider: Provider, attempt: () => Promise<unknown>, fallback: string) {
    if (busy) return;
    setBusy(provider);
    setError(null);
    try {
      await attempt();
      await queryClient.invalidateQueries({ queryKey: qk.me });
      // Closing the browser or the Apple sheet without signing in leaves the user here, with nothing to report.
      if (queryClient.getQueryState(qk.me)?.status === "success") router.replace("/");
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : fallback);
    } finally {
      setBusy(null);
    }
  }

  const signInWithGoogle = () =>
    run(
      "google",
      async () => {
        // Opens the system browser; resolves after it returns to storelah:// with the session cookie stored.
        const res = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
        if (res.error) throw new Error(res.error.message || FAILED);
      },
      FAILED,
    );

  const signInApple = () => run("apple", signInWithApple, APPLE_FAILED);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.ink.bg }]}>
      <View style={styles.hero}>
        <Text variant="title">Storelah</Text>
        <Text tone="ink2">Say what happened. Storelah files it into your apps.</Text>
      </View>
      <View style={styles.actions}>
        {error ? <Banner tone="bad" title="Couldn't sign in" message={error} /> : null}
        {appleAvailable ? (
          <View style={styles.apple} testID="apple-sign-in-group">
            {/* Apple's own button (HIG): its label, logo and colours are drawn natively; black on the light page,
                white on the dark one (HIG "Sign in with Apple": use the white style on dark backgrounds). */}
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={
                theme.dark
                  ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                  : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
              }
              cornerRadius={RADII.md}
              onPress={signInApple}
              style={[styles.appleButton, busy !== null && styles.dimmed]}
              testID="apple-sign-in"
            />
            <Text variant="caption" style={styles.note}>
              With Hide My Email, Apple gives Storelah a private relay address, so this account won’t link to a Google
              sign-in.
            </Text>
          </View>
        ) : null}
        <Button
          label="Continue with Google"
          onPress={signInWithGoogle}
          loading={busy === "google"}
          disabled={busy === "apple"}
          variant={appleAvailable ? "secondary" : "primary"}
          testID="google-sign-in"
        />
        <Button label="Privacy Policy" variant="ghost" onPress={openPrivacyPolicy} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: SPACE.lg, justifyContent: "space-between" },
  hero: { flex: 1, justifyContent: "center", gap: SPACE.sm },
  actions: { gap: SPACE.sm },
  apple: { gap: SPACE.xs },
  appleButton: { height: 44, width: "100%" },
  dimmed: { opacity: 0.5 },
  note: { textAlign: "center" },
});
