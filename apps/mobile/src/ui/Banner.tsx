import { useEffect, useRef } from "react";
import { AccessibilityInfo, Platform, StyleSheet, View } from "react-native";

import { label as platformLabel } from "./copy";
import { Icon, type IconName } from "./Icon";
import { PressableScale } from "./Pressable";
import { Text } from "./Text";
import { contrast } from "@storelah/shared/theme/palettes";

import { RADII, SPACE, useAppTheme, useInk, type Tone } from "./tokens";

export type BannerTone = "info" | "ok" | "warn" | "bad";

export type BannerProps = {
  tone?: BannerTone;
  /** Shown in sentence case on Android (ui/copy.ts), as is the action's label. */
  title: string;
  /** Show `title` exactly as given: a server message, or a title naming user content ("Gym Log did not load"). */
  verbatim?: boolean;
  message?: string;
  action?: { label: string; onPress: () => void };
  /** Shows a close control; banners carrying an action never time out. */
  onDismiss?: () => void;
  testID?: string;
};

// Meaning never by colour alone: every tone carries its own icon shape as well (triangle warns, crossed circle fails).
export const BANNER_TONES: Record<BannerTone, { icon: IconName; tone: Tone }> = {
  info: { icon: "info", tone: "ink2" },
  ok: { icon: "checkCircle", tone: "ok" },
  warn: { icon: "alert", tone: "warn" },
  bad: { icon: "error", tone: "bad" },
};

export function Banner({
  tone = "info",
  title: written,
  verbatim = false,
  message,
  action,
  onDismiss,
  testID,
}: BannerProps) {
  const t = BANNER_TONES[tone];
  // Its box is the ink's surface, so it reads on the page and on a dark ground (Notifications) alike; the action keeps
  // the accent where the accent reads on that surface, else takes the ink.
  const ink = useInk();
  const theme = useAppTheme();
  const actionTone: Tone = contrast(theme.accent, ink.surface) >= 3 ? "accent" : "ink";
  const title = verbatim ? written : platformLabel(written);
  const actionLabel = action ? platformLabel(action.label) : "";
  const urgent = tone === "warn" || tone === "bad";
  // iOS has no live regions: a warning or error is announced once when it appears (or its text changes).
  // Android already speaks it through the assertive live region below, so announcing there too doubles it.
  const announcement = urgent && Platform.OS === "ios" ? [title, message].filter(Boolean).join(". ") : null;
  const announced = useRef<string | null>(null);
  useEffect(() => {
    if (!announcement || announced.current === announcement) return;
    announced.current = announcement;
    AccessibilityInfo.announceForAccessibility(announcement);
  }, [announcement]);
  return (
    <View
      testID={testID}
      accessibilityRole={urgent ? "alert" : undefined}
      accessibilityLiveRegion={urgent ? "assertive" : "polite"}
      style={[styles.banner, { backgroundColor: ink.surface, borderColor: ink.line }]}
    >
      <Icon name={t.icon} tone={t.tone} />
      <View style={styles.text}>
        <Text variant="label">{title}</Text>
        {message ? <Text variant="caption">{message}</Text> : null}
        {action ? (
          <PressableScale
            onPress={action.onPress}
            accessibilityRole="button"
            accessibilityLabel={actionLabel}
            style={styles.action}
          >
            <Text variant="label" system tone={actionTone}>
              {actionLabel}
            </Text>
          </PressableScale>
        ) : null}
      </View>
      {onDismiss ? (
        <PressableScale onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Dismiss">
          <Icon name="close" size={16} tone="ink2" />
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.md,
    borderCurve: "continuous",
  },
  text: { flex: 1, gap: SPACE.xs },
  action: { alignSelf: "flex-start", paddingTop: SPACE.xs },
});
