// The end of the Settings view (web DeleteAppSection): the one destructive action an app has. The person types the
// app's name, then confirms in an alert; the server checks the name again. Afterwards the app's page closes onto the
// Apps tab, which no longer lists it.
import { useRouter, type Href } from "expo-router";
import { useContext, useEffect, useState } from "react";
import { AccessibilityInfo, Keyboard, StyleSheet, View } from "react-native";

import { ApiFailure } from "@/lib/api/client";
import { useDeleteApp, type AppBundle } from "@/lib/api/queries/apps";
import { TreeScrollContext } from "@/renderer/tree/scroll";
import { confirmDestructive } from "@/ui/alerts";
import { label } from "@/ui/copy";
import { Button } from "@/ui/Button";
import { haptic } from "@/ui/haptics";
import { Text } from "@/ui/Text";
import { RADII, SPACE, useInk } from "@/ui/tokens";

import { TextField } from "./inputs";

export function DeleteApp({ app }: { app: Pick<AppBundle["app"], "slug" | "name"> }) {
  const router = useRouter();
  const remove = useDeleteApp(app.slug);
  const ink = useInk();
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim() === app.name;
  const busy = remove.isPending;

  // The page keeps a focused field clear of the keyboard, which leaves the button under this one behind it. This is
  // the end of the page, so once the keyboard is up the page goes to its end.
  const page = useContext(TreeScrollContext);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) return;
    const sub = Keyboard.addListener("keyboardDidShow", () => page?.toEnd());
    return () => sub.remove();
  }, [focused, page]);
  const onFocus = () => {
    setFocused(true);
    if (Keyboard.isVisible()) page?.toEnd();
  };

  const run = async () => {
    if (!matches || busy) return;
    Keyboard.dismiss();
    setError(null);
    const ok = await confirmDestructive(
      label`Delete “${app.name}”?`,
      "All of its tables, entries, recordings and views are removed for good.",
      "Delete App",
      { verbatim: true },
    );
    if (!ok) return;
    remove.mutate(typed.trim(), {
      onSuccess: () => {
        haptic.success();
        AccessibilityInfo.announceForAccessibility(`${app.name} deleted`);
        // Back to Home (the Apps tab's first screen). The page keeps drawing its cached bundle while it closes; with no
        // screen left on it, that cache is collected.
        router.navigate("/apps" as Href);
      },
      onError: (e) => {
        haptic.error();
        setError(
          e instanceof ApiFailure ? e.message : "The app was not deleted. Check your connection, then try again.",
        );
      },
    });
  };

  return (
    <View style={[styles.section, { backgroundColor: ink.surface }]} testID="delete-app">
      <View style={styles.text}>
        <Text variant="heading">{label("Delete This App")}</Text>
        <Text tone="ink2">Removes its tables, entries, recordings and views. This can&apos;t be undone.</Text>
      </View>
      <TextField
        label={`Type ${app.name} to confirm`}
        value={typed}
        onChangeText={setTyped}
        placeholder={app.name}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        editable={!busy}
        returnKeyType="done"
        onSubmitEditing={() => void run()}
        onFocus={onFocus}
        onBlur={() => setFocused(false)}
        testID="delete-app-name"
      />
      {error ? (
        <Text variant="label" tone="bad" accessibilityRole="alert" testID="delete-app-error">
          {error}
        </Text>
      ) : null}
      <Button
        label="Delete App"
        variant="destructive"
        onPress={() => void run()}
        disabled={!matches}
        loading={busy}
        testID="delete-app-confirm"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: SPACE.md,
    padding: SPACE.md,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
  },
  text: { gap: SPACE.xs },
});
