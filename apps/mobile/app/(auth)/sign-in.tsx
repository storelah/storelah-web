// Sign in (Templates board v127 round 94, `r94Welcome()` and its `.au-wel` CSS; round 96's picture): the brand mesh
// with the white wordmark and the picture (a reminder, the week's bars, a question and its answer), "Say it. It’s
// saved.", Google's own button and one footnote. Google only (founder, round 94). The footnote is the AI processing
// consent: pressing Continue agrees (lib/consent.ts), so there is no consent screen. A session signed in without
// consent anywhere (rare) is sent here too, and Continue agrees for it and goes on, with no second trip to Google.
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SvgXml } from "react-native-svg";

import { GoogleButton } from "@/features/sign-in/GoogleButton";
import { SignInMesh } from "@/features/sign-in/Mesh";
import { LiveWelcomePicture } from "@/features/sign-in/LiveWeek";
import { ApiFailure } from "@/lib/api/client";
import { qk } from "@/lib/api/queries/keys";
import { authClient } from "@/lib/auth/client";
import { openPrivacyPolicy } from "@/lib/auth/privacy";
import { useSession } from "@/lib/auth/session";
import { agreeBeforeSignIn, clearPendingConsent, giveConsent } from "@/lib/consent";
import { Banner } from "@/ui/Banner";
import { WORDMARK_SVG_DARK } from "@/ui/BrandMarks";
import { label } from "@/ui/copy";
import { CapTextScale, Text } from "@/ui/Text";
import { FONTS, useTheme } from "@/ui/tokens";

const FAILED = "Google sign-in didn't finish. Try again.";

/**
 * The board's phone draws its status bar 54 tall over the screen; what the board places from the screen's top
 * (`.mesh`'s 66) is that much below the real status bar here, and the 38 under the button is 34 over the home bar.
 */
const BOARD = { statusBar: 54, homeBar: 34 } as const;
const MESH_PAD = { top: 66 - BOARD.statusBar, side: 20, bottom: 28 } as const;
const BUTTONS_BOTTOM = 38 - BOARD.homeBar;

export default function SignIn() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { state, me } = useSession();
  const theme = useTheme();
  const { top, bottom } = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mesh, setMesh] = useState({ width: 0, height: 0 });

  // Signed in, but no consent on this device or the account: this account agrees by continuing.
  const signedInId = state === "needsConsent" ? me?.user.id : undefined;

  async function continueWithGoogle() {
    if (busy) return;
    if (signedInId) {
      giveConsent(signedInId);
      router.replace("/");
      return;
    }
    setBusy(true);
    setError(null);
    // The footnote's agreement, given before the browser opens; the session gives it to whoever signs in.
    agreeBeforeSignIn();
    let failed = false;
    try {
      // Opens the system browser; resolves after it returns to storelah:// with the session cookie stored.
      const res = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
      if (res.error) throw new Error(res.error.message || FAILED);
      await queryClient.invalidateQueries({ queryKey: qk.me });
      // Closing the browser without signing in leaves the user here, with nothing to report.
      if (queryClient.getQueryState(qk.me)?.status === "success") router.replace("/");
    } catch (e) {
      failed = true;
      setError(e instanceof Error && e.message ? e.message : FAILED);
    } finally {
      // Nobody signed in (closed, or it failed): nobody agreed, so the agreement goes. A sign-in that went through but
      // whose answer did not come back (offline) keeps it for when it does.
      const lastError = queryClient.getQueryState(qk.me)?.error;
      if (failed || (lastError instanceof ApiFailure && lastError.action === "signIn")) clearPendingConsent();
      setBusy(false);
    }
  }

  const onMeshLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setMesh((m) => (m.width === width && m.height === height ? m : { width, height }));
  };

  return (
    <CapTextScale>
      <View style={[styles.screen, { backgroundColor: theme.ink.bg }]} testID="sign-in-screen">
        {/* White words over the mesh, in both themes (board `#display.r94-wel .sbar`). */}
        <StatusBar style="light" />
        <View style={[styles.mesh, { paddingTop: top + MESH_PAD.top }]} onLayout={onMeshLayout}>
          <SignInMesh width={mesh.width} height={mesh.height} />
          <View accessible accessibilityRole="image" accessibilityLabel="storelah" style={styles.wordmark}>
            <SvgXml xml={WORDMARK_SVG_DARK} width={146} height={29} />
          </View>
          <LiveWelcomePicture />
        </View>
        <View style={styles.words}>
          <Text variant="largeTitle" tone="ink" numberOfLines={1} adjustsFontSizeToFit style={styles.headline}>
            Say it. It’s saved.
          </Text>
          <Text variant="body" tone="ink2" style={styles.line}>
            Then ask any AI about it.
          </Text>
        </View>
        <View style={[styles.actions, { paddingBottom: bottom + BUTTONS_BOTTOM }]}>
          {error ? <Banner tone="bad" title="Couldn't sign in" message={error} /> : null}
          <GoogleButton onPress={() => void continueWithGoogle()} busy={busy} testID="google-sign-in" />
          <Text variant="caption" tone="ink3" style={styles.foot} testID="sign-in-footnote">
            By continuing, you agree to the{" "}
            <Text
              variant="caption"
              tone="ink2"
              accessibilityRole="link"
              onPress={openPrivacyPolicy}
              style={styles.link}
            >
              {label("Privacy Policy")}
            </Text>
            .
          </Text>
        </View>
      </View>
    </CapTextScale>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  // `.mesh`: the rest of the screen above the words, its foot rounded 32.
  mesh: {
    flex: 1,
    minHeight: 0,
    overflow: "hidden",
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    borderCurve: "continuous",
    paddingHorizontal: MESH_PAD.side,
    paddingBottom: MESH_PAD.bottom,
  },
  wordmark: { width: 146, height: 29 },
  // `.wtxt`: 32 under the mesh, 20 in. "Say it. It’s saved." 700 34/40 on one line; the line under it 400 17/22, 8 down.
  words: { paddingTop: 32, paddingHorizontal: 20 },
  headline: { lineHeight: 40, letterSpacing: -0.68 },
  line: { marginTop: 8, fontSize: 17, lineHeight: 22 },
  // `.wbtns`: 32 under the words, 12 apart, 20 in.
  actions: { marginTop: 32, gap: 12, paddingHorizontal: 20 },
  // `.wfoot`: 4 more under the button, centred, 400 13/18; its link 500 in ink2, underlined.
  foot: { marginTop: 4, textAlign: "center", fontSize: 13, lineHeight: 18 },
  link: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    lineHeight: 18,
    textDecorationLine: "underline",
  },
});
