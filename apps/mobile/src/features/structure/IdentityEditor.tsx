// An app's name (web AppIdentityEditor, name only: the app has no icon on mobile, so its stored icon is neither shown
// nor sent). A sheet (app/apps/[slug]/identity.tsx) opened from the Settings view and from the Apps tab's edit mode.
// Cancel and Save sit in the sheet's top bar, as in an iOS edit sheet; Save waits for the server and keeps the sheet
// open with its reason if it refuses.
import type { Href } from "expo-router";
import { useMemo, useState } from "react";
import { Keyboard, ScrollView, StyleSheet, View } from "react-native";

import { activeTheme } from "@storelah/shared/theme/palettes";

import { ApiFailure } from "@/lib/api/client";
import { useAppBundle, useAppIdentity, type AppBundle } from "@/lib/api/queries/apps";
import { Banner } from "@/ui/Banner";
import { label } from "@/ui/copy";
import { haptic } from "@/ui/haptics";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import {
  accentShows,
  AppThemeProvider,
  RADII,
  SPACE,
  useAppTheme,
  useTheme,
  useThemedStyles,
  type ThemeLook,
} from "@/ui/tokens";

import { TextField } from "./inputs";

/** The identity sheet of an app, by slug. */
export const identityHref = (slug: string) => `/apps/${encodeURIComponent(slug)}/identity` as Href;

/** The longest name the server takes (PATCH /api/apps/:slug). */
export const NAME_MAX = 30;

function Editor({ app, onClose }: { app: AppBundle["app"]; onClose: () => void }) {
  const save = useAppIdentity(app.slug);
  const theme = useAppTheme();
  const page = useTheme();
  const themed = useThemedStyles(makeThemed);
  // Save in the app's accent, or in ink where the default near-black would vanish on the dark page.
  const saveTone = accentShows(theme, page.ink.bg) ? "accent" : "ink";
  const [name, setName] = useState(app.name);
  const trimmed = name.trim();
  const busy = save.isPending;
  const ready = trimmed.length > 0 && !busy;

  const onSave = () => {
    if (!ready) return;
    Keyboard.dismiss();
    save.mutate(
      { name: trimmed },
      {
        onSuccess: () => {
          haptic.success();
          onClose();
        },
        onError: () => haptic.error(),
      },
    );
  };

  const error = save.error
    ? save.error instanceof ApiFailure
      ? save.error.message
      : "Not saved. Check your connection, then try again."
    : null;

  return (
    // The sheet's own ScrollView is its root (a formSheet lays out a ScrollView under a sibling header over that
    // header): the bar is its first child, pinned with stickyHeaderIndices so Cancel and Save stay in reach.
    <ScrollView
      testID="identity-sheet"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      stickyHeaderIndices={[0]}
      style={[styles.fill, themed.page]}
    >
      {/* A sticky header's own style moves to the wrapper RN draws around it: the row lives one level in. */}
      <View style={themed.page}>
        <View style={[styles.bar, themed.bar]}>
          <PressableScale
            onPress={onClose}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            feedback="opacity"
            testID="identity-cancel"
            style={styles.barButton}
          >
            <Text variant="label" system tone="ink2">
              Cancel
            </Text>
          </PressableScale>
          <Text variant="heading" style={styles.barTitle} numberOfLines={1}>
            {label("Rename App")}
          </Text>
          <PressableScale
            onPress={onSave}
            disabled={!ready}
            accessibilityRole="button"
            accessibilityLabel="Save"
            accessibilityState={{ disabled: !ready, busy }}
            feedback="opacity"
            testID="identity-save"
            style={[styles.barButton, styles.barEnd]}
          >
            <Text variant="label" system tone={ready ? saveTone : "ink3"}>
              {busy ? "Saving…" : "Save"}
            </Text>
          </PressableScale>
        </View>
      </View>
      <View style={styles.content}>
        <TextField
          label="Name"
          value={name}
          onChangeText={setName}
          maxLength={NAME_MAX}
          placeholder="One or two words"
          editable={!busy}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={onSave}
          testID="identity-name"
        />
        {error ? (
          <Text variant="label" tone="bad" accessibilityRole="alert" testID="identity-error">
            {error}
          </Text>
        ) : null}
      </View>
    </ScrollView>
  );
}

export function IdentityEditor({ slug, onClose }: { slug: string; onClose: () => void }) {
  const { data: bundle, error, refetch } = useAppBundle(slug);
  const theme = useMemo(() => (bundle ? activeTheme(bundle.app) : null), [bundle]);
  if (!bundle) {
    return (
      <View style={styles.content}>
        {error ? (
          <Banner
            tone="bad"
            title="This app did not load"
            message="Check your connection, then try again."
            action={{ label: "Try Again", onPress: () => void refetch() }}
          />
        ) : (
          <Skeleton height={80} radius={RADII.lg} />
        )}
      </View>
    );
  }
  return (
    <AppThemeProvider theme={theme}>
      {/* Keyed so each app (and each saved name) opens from its current value. */}
      <Editor key={`${bundle.app.slug}:${bundle.app.name}`} app={bundle.app} onClose={onClose} />
    </AppThemeProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACE.sm,
    paddingTop: SPACE.sm,
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  barButton: { minWidth: 72, minHeight: 44, justifyContent: "center", paddingHorizontal: SPACE.sm },
  barEnd: { alignItems: "flex-end" },
  barTitle: { flex: 1, textAlign: "center" },
  content: { padding: SPACE.md, gap: SPACE.md },
});

// Colour only, one set per scheme (useThemedStyles): the sheet on the page's colour, the pinned bar's hairline.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    page: { backgroundColor: t.ink.bg },
    bar: { borderBottomColor: t.ink.line },
  });
