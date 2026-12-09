import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import type { PassResponse, WaitlistResponse } from "@storelah/shared/api/contracts";
import { routes } from "@storelah/shared/api/routes";

import { ApiFailure, apiPost } from "@/lib/api/client";
import { qk } from "@/lib/api/queries/keys";
import { signOutAndReset } from "@/lib/auth/session";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { label } from "@/ui/copy";
import { Screen } from "@/ui/Screen";
import { Text } from "@/ui/Text";
import { caretOf, FONTS, RADII, SPACE, TYPE, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";

const GENERIC = "Something went wrong. Try again.";
// The waitlist route answers with codes, not sentences (src/components/landing/WaitlistForm.tsx has the same copy).
const WAITLIST_ERRORS: Record<string, string> = {
  invalid_email: "That email doesn't look right.",
  rate_limited: "Too many tries. Wait a minute.",
};
const JOINED = "You're on the list. We'll email you at launch.";
const ALREADY_JOINED = "You're already on the list. We'll email you at launch.";

type Status = { tone: "ok" | "bad"; text: string } | null;

export default function Invite() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const code = useRef("");
  const email = useRef("");
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [listBusy, setListBusy] = useState(false);
  const [listStatus, setListStatus] = useState<Status>(null);

  async function submitCode() {
    const value = code.current.trim();
    if (!value) return setCodeError("Enter your invite code.");
    setCodeBusy(true);
    setCodeError(null);
    try {
      await apiPost<PassResponse>(routes.prereleasePass(), { code: value });
      await queryClient.invalidateQueries({ queryKey: qk.me });
      router.replace("/");
    } catch (e) {
      // 400 "That code isn't right." and 429 "Too many tries…" are shown as the server words them.
      setCodeError(e instanceof ApiFailure ? e.message : GENERIC);
    } finally {
      setCodeBusy(false);
    }
  }

  async function joinWaitlist() {
    const value = email.current.trim();
    if (!value) return setListStatus({ tone: "bad", text: "Enter your email to join." });
    setListBusy(true);
    setListStatus(null);
    try {
      const res = await apiPost<WaitlistResponse>(routes.waitlist(), { email: value, source: "app" });
      setListStatus({ tone: "ok", text: res.alreadyJoined ? ALREADY_JOINED : JOINED });
    } catch (e) {
      const known = e instanceof ApiFailure ? WAITLIST_ERRORS[e.message] : undefined;
      setListStatus({ tone: "bad", text: known ?? GENERIC });
    } finally {
      setListBusy(false);
    }
  }

  async function switchAccount() {
    await signOutAndReset(queryClient);
    router.replace("/sign-in");
  }

  const theme = useTheme();
  const themed = useThemedStyles(makeThemed);
  return (
    <Screen contentContainerStyle={styles.content}>
      <Text variant="title">{label("Invite Code")}</Text>
      <Text tone="ink2">Storelah is in pre-release. Enter the code you were given to get in.</Text>
      <TextInput
        accessibilityLabel="Invite code"
        placeholder="Invite code"
        placeholderTextColor={theme.placeholder}
        keyboardAppearance={theme.keyboard}
        {...caretOf(theme)}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="go"
        onChangeText={(t) => (code.current = t)}
        onSubmitEditing={submitCode}
        style={[styles.input, themed.input]}
        testID="invite-code"
      />
      {codeError ? <Banner tone="bad" title="Code not accepted" message={codeError} /> : null}
      <Button label="Continue" onPress={submitCode} loading={codeBusy} testID="invite-submit" />

      <View style={[styles.divider, themed.divider]} testID="invite-divider" />

      <Text variant="heading">{label("No Code Yet?")}</Text>
      <Text tone="ink2">{"Join the waitlist and we'll email you when Storelah opens."}</Text>
      <TextInput
        accessibilityLabel="Email address"
        placeholder="you@example.com"
        placeholderTextColor={theme.placeholder}
        keyboardAppearance={theme.keyboard}
        {...caretOf(theme)}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="send"
        onChangeText={(t) => (email.current = t)}
        onSubmitEditing={joinWaitlist}
        style={[styles.input, themed.input]}
        testID="waitlist-email"
      />
      {listStatus ? (
        <Banner
          tone={listStatus.tone}
          title={listStatus.tone === "ok" ? "Joined" : "Not joined"}
          message={listStatus.text}
        />
      ) : null}
      <Button label="Join the Waitlist" variant="secondary" onPress={joinWaitlist} loading={listBusy} />
      <Button label="Use Another Account" variant="ghost" onPress={switchAccount} />
    </Screen>
  );
}

// Layout and type: the same in both schemes.
const styles = StyleSheet.create({
  content: { padding: SPACE.lg, gap: SPACE.md },
  input: {
    minHeight: 44,
    paddingHorizontal: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.md,
    borderCurve: "continuous",
    fontFamily: FONTS.regular,
    fontSize: TYPE.lg,
  },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: SPACE.sm },
});

// Colour: one set per scheme (ui/tokens.ts useThemedStyles).
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    input: { borderColor: t.ink.lineStrong, color: t.ink.ink },
    divider: { backgroundColor: t.ink.line },
  });
