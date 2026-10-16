import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, TextInput } from "react-native";

import { authClient } from "@/lib/auth/client";
import { endSession } from "@/lib/auth/sign-out";
import { confirmDestructive, inform } from "@/ui/alerts";
import { Banner } from "@/ui/Banner";
import { Button } from "@/ui/Button";
import { Screen } from "@/ui/Screen";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, PLACEHOLDER, RADII, SPACE, TYPE } from "@/ui/tokens";

export const CONFIRM_WORD = "DELETE";
const FAILED = "Your account wasn't deleted. Try again.";
const REAUTH = "Sign in with Google again to confirm it's you.";

/** Thrown when the user re-authenticated as someone else: the session on the device is no longer theirs. */
class SwitchedAccount extends Error {}

/**
 * Deletes the signed-in account (better-auth deleteUser). A Google-only account needs a fresh session, so when the
 * server answers SESSION_EXPIRED the user signs in with Google again and the delete is tried once more, but only if
 * that sign-in is the same account: deleting whoever signed in last would be the wrong account.
 */
export async function deleteAccount(userId: string): Promise<void> {
  let res = await authClient.deleteUser();
  if (res.error?.code === "SESSION_EXPIRED") {
    const signIn = await authClient.signIn.social({ provider: "google", callbackURL: "/" });
    if (signIn.error) throw new Error(REAUTH);
    const session = await authClient.getSession();
    const who = session.data?.user.id;
    if (who && who !== userId) throw new SwitchedAccount("That was a different Google account. Nothing was deleted.");
    if (!who) throw new Error(REAUTH);
    res = await authClient.deleteUser();
  }
  // Still expired: the Google sheet was closed without signing in.
  if (res.error) throw new Error(res.error.code === "SESSION_EXPIRED" ? REAUTH : res.error.message || FAILED);
}

export function DeleteAccount({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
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
        placeholderTextColor={PLACEHOLDER}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        value={typed}
        onChangeText={setTyped}
        editable={!busy}
        style={styles.input}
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
    borderColor: COLORS.lineStrong,
    borderRadius: RADII.md,
    borderCurve: "continuous",
    fontFamily: FONTS.regular,
    fontSize: TYPE.lg,
    color: COLORS.ink,
  },
});
