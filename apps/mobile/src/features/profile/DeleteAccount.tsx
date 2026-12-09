import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, TextInput } from "react-native";

import { appleSignInAvailable, signInWithApple } from "@/lib/auth/apple";
import { authClient } from "@/lib/auth/client";
import { endSession } from "@/lib/auth/sign-out";
import { chooseAction, confirmDestructive, inform } from "@/ui/alerts";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { Screen } from "@/ui/Screen";
import { Text } from "@/ui/Text";
import { caretOf, FONTS, RADII, SPACE, TYPE, useInk, useTheme } from "@/ui/tokens";

export const CONFIRM_WORD = "DELETE";
const FAILED = "Your account wasn't deleted. Try again.";

/** The providers a person can sign in again with to confirm a delete. */
export type ReauthProvider = "google" | "apple";

const PROVIDER_NAME: Record<ReauthProvider, string> = { google: "Google", apple: "Apple" };
/** What to say when the delete still needs a fresh sign-in with `provider`. */
export const reauthMessage = (provider: ReauthProvider) =>
  `Sign in with ${PROVIDER_NAME[provider]} again to confirm it's you.`;
const SWITCHED: Record<ReauthProvider, string> = {
  google: "That was a different Google account. Nothing was deleted.",
  apple: "That was a different Apple Account. Nothing was deleted.",
};
const APPLE_ELSEWHERE =
  "This account signs in with Apple, which isn't available here. Delete it from the iPhone you sign in on.";

/** Thrown when the user re-authenticated as someone else: the session on the device is no longer theirs. */
class SwitchedAccount extends Error {}
/** Thrown when the user closed the provider choice or the Apple sheet: nothing happened and nothing needs saying. */
class Cancelled extends Error {}

/** The Google and Apple accounts linked to the signed-in user (GET /list-accounts, which needs no fresh session). */
async function linkedProviders(): Promise<ReauthProvider[]> {
  const res = await authClient.listAccounts();
  if (res.error || !res.data) throw new Error(FAILED);
  const ids = new Set(res.data.map((a) => a.providerId));
  return (["apple", "google"] as const).filter((p) => ids.has(p));
}

/**
 * Which provider to confirm with: the one the account signs in with, or the person's pick when it has both and this
 * device can use both. Apple needs an iPhone with the Apple button on; an Apple-only account elsewhere can't confirm.
 */
async function pickProvider(): Promise<ReauthProvider> {
  const linked = await linkedProviders();
  const usable = (await appleSignInAvailable()) ? linked : linked.filter((p) => p !== "apple");
  if (usable.length === 0) throw new Error(linked.includes("apple") ? APPLE_ELSEWHERE : FAILED);
  if (usable.length === 1) return usable[0]!;
  const choice = await chooseAction("Confirm It's You", "Sign in again to delete your account.", [
    "Confirm with Apple",
    "Confirm with Google",
  ]);
  if (choice === null) throw new Cancelled();
  return choice === 0 ? "apple" : "google";
}

/** Signs in again with `provider`, which replaces the device's session with a fresh one if it is the same person. */
async function reauthenticate(provider: ReauthProvider): Promise<void> {
  if (provider === "apple") {
    // signInWithApple sends Apple the SHA-256 of a fresh nonce and the server the nonce itself.
    const result = await signInWithApple();
    if (result.status === "cancelled") throw new Cancelled();
    return;
  }
  const signIn = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
  if (signIn.error) throw new Error(reauthMessage("google"));
}

/**
 * Deletes the signed-in account (better-auth deleteUser). A social-only account needs a fresh session (one day), so
 * when the server answers SESSION_EXPIRED the user signs in again with the provider the account uses (Google, Apple,
 * or their pick when it has both) and the delete is tried once more, but only if that sign-in is the same account:
 * deleting whoever signed in last would be the wrong account.
 */
export async function deleteAccount(userId: string): Promise<void> {
  let res = await authClient.deleteUser();
  let provider: ReauthProvider | null = null;
  if (res.error?.code === "SESSION_EXPIRED") {
    provider = await pickProvider();
    await reauthenticate(provider);
    const session = await authClient.getSession();
    const who = session.data?.user.id;
    if (who && who !== userId) throw new SwitchedAccount(SWITCHED[provider]);
    if (!who) throw new Error(reauthMessage(provider));
    res = await authClient.deleteUser();
  }
  // Still expired: the Google browser was closed without signing in.
  if (res.error) {
    throw new Error(
      res.error.code === "SESSION_EXPIRED" && provider ? reauthMessage(provider) : res.error.message || FAILED,
    );
  }
}

export function DeleteAccount({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const ink = useInk();
  const theme = useTheme();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const armed = typed.trim() === CONFIRM_WORD;

  async function run() {
    const ok = await confirmDestructive(
      "Delete Your Account?",
      "Your apps, entries, recordings and published templates are deleted. This can't be undone.",
      "Delete Account",
    );
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(userId);
    } catch (e) {
      // Closing the provider choice or the Apple sheet is a change of mind: still signed in, nothing to report.
      if (e instanceof Cancelled) {
        setBusy(false);
        return;
      }
      if (e instanceof SwitchedAccount) {
        // The device now holds another account's session; say why, then end it rather than show the old user's data.
        await inform("Nothing Was Deleted", e.message);
        await endSession(queryClient);
        router.replace("/sign-in");
        return;
      }
      setError(e instanceof Error && e.message ? e.message : FAILED);
      setBusy(false);
      return;
    }
    // Deletion is done on the server; say so before the sign-in wall replaces this screen (HIG, App Review 5.1.1(v)).
    await inform("Account Deleted", "Your account and its data were deleted.");
    await endSession(queryClient);
    router.replace("/sign-in");
  }

  return (
    <Screen>
      <Text tone="ink2">
        Deleting your account removes your apps, their entries and recordings, and every template you published from the
        gallery. It can&apos;t be undone.
      </Text>
      <Text variant="label">{`Type ${CONFIRM_WORD} to confirm`}</Text>
      <TextInput
        accessibilityLabel={`Type ${CONFIRM_WORD} to confirm`}
        placeholder={CONFIRM_WORD}
        placeholderTextColor={theme.placeholder}
        keyboardAppearance={theme.keyboard}
        {...caretOf(theme)}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        value={typed}
        onChangeText={setTyped}
        editable={!busy}
        style={[styles.input, { borderColor: ink.lineStrong, color: ink.ink }]}
        testID="delete-confirm"
      />
      {error ? <Banner tone="bad" title="Not deleted" message={error} /> : null}
      <Button
        label="Delete Account"
        variant="destructive"
        disabled={!armed}
        loading={busy}
        onPress={run}
        testID="delete-account"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 44,
    paddingHorizontal: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.md,
    borderCurve: "continuous",
    fontFamily: FONTS.regular,
    fontSize: TYPE.lg,
  },
});
