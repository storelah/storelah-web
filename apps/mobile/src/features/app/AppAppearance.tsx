// The app's appearance (web AppHeader `AppSettings`): its colour, and whether its own page uses that colour. A colour
// tints the app's components only (tabs, buttons, charts); the canvas stays white. Switched off, the app looks plain
// and the colour shows only on its card. Changes apply at once and roll back if the save fails.
import { StyleSheet, Switch, View } from "react-native";
import Animated from "react-native-reanimated";

import { APP_COLORS, type AppColor } from "@storelah/shared/domain/enums";
import { APP_THEMES } from "@storelah/shared/theme/palettes";

import { useAppAppearance, type AppBundle } from "@/lib/api/queries/apps";
import { FADE_IN, FADE_OUT } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { accentShows, RADII, SPACE, useAppTheme, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";

const CHOICES: (AppColor | null)[] = [null, ...APP_COLORS];
const SWATCH = 28;

export function AppAppearance({ app }: { app: AppBundle["app"] }) {
  const theme = useAppTheme();
  const page = useTheme();
  const look = useThemedStyles(makeThemed);
  const { mutate, isError } = useAppAppearance(app.slug);
  const { color, themed } = app;

  return (
    // State indication, occasional: a short fade in on opening, opacity only (Reduce Motion keeps it).
    <Animated.View entering={FADE_IN} exiting={FADE_OUT} testID="app-appearance" style={[styles.panel, look.panel]}>
      <View style={styles.group}>
        <Text variant="label">Colour</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel="App colour" style={styles.swatches}>
          {CHOICES.map((k) => {
            const label = k ? APP_THEMES[k].label : "No colour";
            const checked = color === k;
            return (
              <PressableScale
                key={k ?? "none"}
                onPress={() => {
                  if (!checked) mutate({ color: k });
                }}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ checked }}
                haptic="selection"
                testID={`app-colour-${k ?? "none"}`}
                style={styles.target}
              >
                <View style={[styles.ring, checked && look.ringOn]}>
                  <View
                    style={[styles.swatch, k ? { backgroundColor: APP_THEMES[k].swatch } : [styles.none, look.none]]}
                  />
                </View>
              </PressableScale>
            );
          })}
        </View>
      </View>

      <View style={styles.group}>
        <View style={styles.row}>
          <Text variant="label" style={styles.grow}>
            Colour this app
          </Text>
          <Switch
            value={themed && color != null}
            onValueChange={(next) => mutate({ themed: next })}
            disabled={color == null}
            trackColor={{ true: accentShows(theme, page.ink.bg) ? theme.accent : page.brand, false: page.ink.surface2 }}
            accessibilityLabel="Colour this app"
            testID="app-themed"
          />
        </View>
        <Text variant="caption" tone="ink3">
          {color == null
            ? "Pick a colour first."
            : themed
              ? `Tabs, buttons and charts take the colour. The background stays ${page.dark ? "dark" : "white"}.`
              : "This app looks plain. Its colour shows only on its card."}
        </Text>
      </View>
      {isError ? (
        <Text variant="caption" tone="bad" accessibilityLiveRegion="polite">
          Could not save that. Check your connection, then try again.
        </Text>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: SPACE.md,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
  },
  group: { gap: SPACE.sm },
  swatches: { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -SPACE.sm },
  target: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  ring: {
    width: SWATCH + 8,
    height: SWATCH + 8,
    borderRadius: (SWATCH + 8) / 2,
    borderWidth: 2,
    borderColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
  },
  swatch: { width: SWATCH, height: SWATCH, borderRadius: SWATCH / 2 },
  none: { borderWidth: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  grow: { flex: 1 },
});

// Colour only, one set per scheme (useThemedStyles): the panel on the page with its hairline, the chosen ring in ink,
// the "No colour" swatch as an empty page-coloured disc.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    panel: { backgroundColor: t.ink.bg, borderColor: t.ink.line },
    ringOn: { borderColor: t.ink.ink },
    none: { backgroundColor: t.ink.bg, borderColor: t.ink.lineStrong },
  });
