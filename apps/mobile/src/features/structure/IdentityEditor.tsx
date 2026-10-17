// How an app appears on the home screen (web AppIdentityEditor): its name and icon (each icon brings its own colours),
// with the icon drawn as the grid draws it. A sheet (app/apps/[slug]/identity.tsx) opened from the app's icon on its
// page and from the Settings view. Cancel and Save sit in the sheet's top bar, as in an iOS edit sheet, so they stay
// reachable while the icons scroll; Save waits for the server and keeps the sheet open with its reason if it refuses.
import type { Href } from "expo-router";
import { useMemo, useState } from "react";
import { Keyboard, ScrollView, StyleSheet, View } from "react-native";

import { APP_ICON_KEYS, APP_ICON_LABELS, appIconOf, type AppIconKey } from "@storelah/shared/app/app-icons";
import { activeTheme } from "@storelah/shared/theme/palettes";

import { AppIcon } from "@/features/apps/AppIcon";
import { ApiFailure } from "@/lib/api/client";
import { useAppBundle, useAppIdentity, type AppBundle } from "@/lib/api/queries/apps";
import { Banner } from "@/ui/Banner";
import { label } from "@/ui/copy";
import { haptic } from "@/ui/haptics";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Skeleton } from "@/ui/Skeleton";
import { Text } from "@/ui/Text";
import { AppThemeProvider, COLORS, RADII, SPACE, useAppTheme } from "@/ui/tokens";

import { TextField } from "./inputs";

/** The identity sheet of an app, by slug. */
export const identityHref = (slug: string) => `/apps/${encodeURIComponent(slug)}/identity` as Href;

/** The longest name the server takes (PATCH /api/apps/:slug). */
export const NAME_MAX = 30;

function IconChoice({ icon, selected, onPress }: { icon: AppIconKey; selected: boolean; onPress: () => void }) {
  const theme = useAppTheme();
  return (
    <View style={styles.cell}>
      <PressableScale
        onPress={onPress}
        accessibilityRole="radio"
        accessibilityLabel={APP_ICON_LABELS[icon]}
        accessibilityState={{ checked: selected }}
        testID={`identity-icon-${icon}`}
        style={[styles.choice, selected && { borderColor: theme.accent, backgroundColor: COLORS.surface }]}
      >
        <AppIcon app={{ slug: icon, name: icon, icon }} size={56} />
        {selected ? (
          <View style={[styles.check, { backgroundColor: theme.accent }]}>
            <Icon name="check" size={12} tone="accentInk" strokeWidth={2.5} />
          </View>
        ) : null}
      </PressableScale>
    </View>
  );
}

function Editor({ app, onClose }: { app: AppBundle["app"]; onClose: () => void }) {
  const save = useAppIdentity(app.slug);
  const [name, setName] = useState(app.name);
  const [icon, setIcon] = useState<AppIconKey>(() => appIconOf(app).icon);
  const trimmed = name.trim();
  const busy = save.isPending;
  const ready = trimmed.length > 0 && !busy;

  const onSave = () => {
    if (!ready) return;
    Keyboard.dismiss();
    save.mutate(
      { name: trimmed, icon },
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
      style={styles.fill}
    >
      {/* A sticky header's own style moves to the wrapper RN draws around it: the row lives one level in. */}
      <View style={styles.barPin}>
        <View style={styles.bar}>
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
            {label("Edit App")}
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
            <Text variant="label" system tone={ready ? "accent" : "ink3"}>
              {busy ? "Saving…" : "Save"}
            </Text>
          </PressableScale>
        </View>
      </View>
      <View style={styles.content}>
        <View style={styles.top}>
          <View testID="identity-preview">
            <AppIcon app={{ slug: app.slug, name: trimmed || app.name, icon }} size={80} />
          </View>
          <View style={styles.grow}>
            <TextField
              label="Name"
              value={name}
              onChangeText={setName}
              maxLength={NAME_MAX}
              placeholder="One or two words"
              editable={!busy}
              returnKeyType="done"
              onSubmitEditing={onSave}
              testID="identity-name"
            />
          </View>
        </View>
        {error ? (
          <Text variant="label" tone="bad" accessibilityRole="alert" testID="identity-error">
            {error}
          </Text>
        ) : null}
        <Text variant="label" tone="ink2">
          Icon
        </Text>
        <View accessibilityRole="radiogroup" accessibilityLabel="Icon" style={styles.grid}>
          {APP_ICON_KEYS.map((k) => (
            <IconChoice
              key={k}
              icon={k}
              selected={icon === k}
              onPress={() => {
                if (icon === k) return;
                haptic.selection();
                setIcon(k);
              }}
            />
          ))}
        </View>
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
      {/* Keyed so each app (and each saved identity) opens from its current values. */}
      <Editor key={`${bundle.app.slug}:${bundle.app.name}:${bundle.app.icon}`} app={bundle.app} onClose={onClose} />
    </AppThemeProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  barPin: { backgroundColor: COLORS.bg },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACE.sm,
    paddingTop: SPACE.sm,
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.line,
  },
  barButton: { minWidth: 72, minHeight: 44, justifyContent: "center", paddingHorizontal: SPACE.sm },
  barEnd: { alignItems: "flex-end" },
  barTitle: { flex: 1, textAlign: "center" },
  content: { padding: SPACE.md, gap: SPACE.md },
  top: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  grow: { flex: 1, minWidth: 0 },
  grid: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -SPACE.xs },
  cell: { width: "25%", padding: SPACE.xs },
  choice: {
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    borderWidth: 2,
    borderColor: "transparent",
  },
  check: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
});
