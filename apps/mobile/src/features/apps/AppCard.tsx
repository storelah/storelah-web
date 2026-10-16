// An app as a small window (web AppCard.tsx): its first table's columns over skeleton rows, framed by the app's
// palette, with its 3D icon on the top-right corner and its name underneath. The whole card opens the app.
import { useRouter } from "expo-router";
import { memo } from "react";
import { StyleSheet, View } from "react-native";

import type { AppsResponse } from "@storelah/shared/api/contracts";
import { APP_THEMES, resolveThemeTokens } from "@storelah/shared/theme/palettes";

import { LINKS } from "@/lib/links";
import { PressableScale, type PressAction } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

import { AppIcon } from "./AppIcon";

export type AppWithCollections = AppsResponse["apps"][number];

const COLS = 4;
const ROWS = Array.from({ length: 6 }, (_, i) => i);
const ICON = 44;

type AppCardProps = {
  app: AppWithCollections;
  /** In place of opening the app (edit mode: the name and icon sheet). */
  onPress?: () => void;
  accessibilityHint?: string;
  /** VoiceOver and TalkBack's other actions on the card (what its long press offers). */
  actions?: readonly PressAction[];
};

function AppCardImpl({ app, onPress, accessibilityHint = "Opens the app", actions }: AppCardProps) {
  const router = useRouter();
  const theme = app.color ? APP_THEMES[app.color] : null;
  const tokens = resolveThemeTokens(theme);
  const table = app.collections[0];
  const cols = table?.fields.slice(0, COLS) ?? [];
  // Always four columns, so every window has the same grid; unnamed ones stay blank.
  const heads = Array.from({ length: COLS }, (_, i) => cols[i]?.label ?? "");
  const frame = theme ? { borderColor: theme.card.border } : null;

  return (
    <PressableScale
      onPress={onPress ?? (() => router.push(LINKS.app(app.slug)))}
      accessibilityRole="button"
      accessibilityLabel={app.name}
      accessibilityHint={accessibilityHint}
      actions={actions}
      testID={`app-card-${app.slug}`}
      style={styles.card}
    >
      <View style={styles.stage}>
        {/* A drawing at a fixed aspect ratio: its text does not follow Dynamic Type (the name below does). */}
        <View style={[styles.window, frame]}>
          <View style={[styles.bar, theme ? { backgroundColor: theme.card.bar } : null]}>
            <Text variant="caption" tone="ink3" numberOfLines={1} allowFontScaling={false} style={styles.title}>
              {table?.label ?? app.name}
            </Text>
          </View>
          <View style={[styles.grid, frame]}>
            <View style={styles.row}>
              {heads.map((label, i) => (
                <Text key={i} tone="ink3" numberOfLines={1} allowFontScaling={false} style={[styles.cell, styles.head]}>
                  {label}
                </Text>
              ))}
            </View>
            {ROWS.map((r) => (
              <View key={r} style={[styles.row, styles.line]}>
                {heads.map((_, i) => (
                  <View key={i} style={styles.cell}>
                    {/* The data tone at low strength: the palette shows through the rows, the canvas stays white. */}
                    <View style={[styles.pill, { backgroundColor: tokens.data }]} />
                  </View>
                ))}
              </View>
            ))}
          </View>
        </View>
        <View style={styles.icon}>
          <AppIcon app={app} size={ICON} />
        </View>
      </View>
      <View style={styles.name}>
        {theme ? <View style={[styles.dot, { backgroundColor: theme.swatch }]} /> : null}
        <Text variant="label" numberOfLines={2} style={styles.nameText}>
          {app.name}
        </Text>
      </View>
    </PressableScale>
  );
}

/** Memoised: the grid re-renders when the query refetches, and unchanged apps keep their cards. */
export const AppCard = memo(AppCardImpl);

const styles = StyleSheet.create({
  card: { flex: 1, gap: SPACE.sm },
  stage: { paddingTop: SPACE.md, paddingRight: SPACE.sm },
  window: {
    aspectRatio: 16 / 13,
    overflow: "hidden",
    backgroundColor: COLORS.bg,
    borderColor: COLORS.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.md,
    borderCurve: "continuous",
  },
  bar: { backgroundColor: COLORS.surface, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xs },
  title: { fontSize: 10, lineHeight: 14 },
  grid: {
    margin: SPACE.sm,
    flex: 1,
    overflow: "hidden",
    borderColor: COLORS.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.sm / 2,
  },
  row: { flex: 1, flexDirection: "row", alignItems: "center" },
  line: { borderTopColor: COLORS.line, borderTopWidth: StyleSheet.hairlineWidth },
  cell: { flex: 1, paddingHorizontal: 3, justifyContent: "center" },
  head: { fontSize: 7, lineHeight: 9 },
  pill: { height: 3, width: "66%", borderRadius: 2, opacity: 0.18 },
  icon: { position: "absolute", top: 0, right: 0 },
  name: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: SPACE.xs },
  dot: { width: 8, height: 8, borderRadius: 4 },
  nameText: { textAlign: "center", flexShrink: 1 },
});
