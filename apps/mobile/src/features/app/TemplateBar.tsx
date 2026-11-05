// The app page's chrome on a fixed template (`poc.html` SCREENS.app): a glass bar over the page with a round back button,
// the app's name once the big title has gone under it, and round Claude and Settings buttons; the big title and "Overview |
// Data" under it. Other apps keep the native bar.
import { BlurView } from "expo-blur";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { G, Rect } from "react-native-svg";

import { BinTarget } from "@/features/capture/BinTarget";
import { LINKS } from "@/lib/links";
import { Segmented } from "@/renderer/blocks/Segmented";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { BAR_GLASS, CLAUDE_MARK, COLORS, FONTS, OK_DOT } from "@/ui/tokens";

/** The bar under the status bar: its 44 pt buttons and 12 pt below them. */
const BAR_BODY = 44 + 12;
/** How far the page scrolls before the big title has gone under the bar: 8 pt above it and its 38 pt line. */
const TITLE_UNDER = 46;

export const useTemplateBarHeight = () => useSafeAreaInsets().top + BAR_BODY;

const SPOKES = Array.from({ length: 12 }, (_, k) => k * 30);

/** The Claude button's mark (`poc.html` I.claude). */
export function ClaudeMark({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <G translateX={12} translateY={12} fill={CLAUDE_MARK}>
        {SPOKES.map((deg) => (
          <Rect key={deg} x={-1.25} y={-11} width={2.5} height={8.5} rx={1.25} rotation={deg} />
        ))}
      </G>
    </Svg>
  );
}

export function TemplateBar({
  slug,
  name,
  settings,
  claudeOn,
  scrollY,
  onSettings,
  onClaude,
}: {
  slug: string;
  name: string;
  settings: boolean;
  claudeOn: boolean;
  scrollY: SharedValue<number>;
  onSettings: () => void;
  onClaude: () => void;
}) {
  const router = useRouter();
  const { top } = useSafeAreaInsets();
  const titled = useAnimatedStyle(() => ({
    opacity: withTiming(scrollY.get() >= TITLE_UNDER ? 1 : 0, { duration: 120 }),
  }));
  return (
    <View style={[styles.bar, { paddingTop: top, height: top + BAR_BODY }]} testID="app-bar">
      <BlurView intensity={40} tint="light" style={StyleSheet.absoluteFill} />
      <Animated.View style={[styles.line, titled]} />
      <PressableScale
        onPress={() => (router.canGoBack() ? router.back() : router.navigate(LINKS.home))}
        accessibilityRole="button"
        accessibilityLabel="Back to Home"
        style={styles.glass}
        testID="app-back"
      >
        <Icon name="back" size={20} tone="ink" strokeWidth={2} />
      </PressableScale>
      <Animated.View pointerEvents="none" style={[styles.name, { top: top + 10 }, titled]}>
        <BinTarget slug={slug}>
          <Text style={styles.nameWords} numberOfLines={1} testID="app-bar-title">
            {name}
          </Text>
        </BinTarget>
      </Animated.View>
      <View style={styles.right}>
        <PressableScale
          onPress={onClaude}
          accessibilityRole="button"
          accessibilityLabel={claudeOn ? "Claude connected" : "Connect Claude"}
          style={styles.glass}
          testID="app-claude"
        >
          <ClaudeMark />
          {claudeOn ? <View style={styles.okDot} testID="app-claude-on" /> : null}
        </PressableScale>
        <PressableScale
          onPress={onSettings}
          accessibilityRole="button"
          accessibilityLabel={settings ? "Back to overview" : "Settings"}
          accessibilityState={{ selected: settings }}
          style={[styles.glass, settings ? styles.glassOn : null]}
          testID="app-settings-button"
        >
          <Icon name="settings" size={22} tone="ink" strokeWidth={1.7} />
        </PressableScale>
      </View>
    </View>
  );
}

const SWITCH = [
  { value: "overview", label: "Overview" },
  { value: "data", label: "Data" },
] as const;

/** The big title and, off Settings, the switch: what heads the page under the bar. */
export function TemplatePageHead({
  name,
  view,
  onView,
}: {
  name: string;
  view: "overview" | "data" | "structure";
  onView: (view: "overview" | "data") => void;
}) {
  return (
    <>
      <Text style={styles.big} accessibilityRole="header" testID="app-big-title">
        {name}
      </Text>
      {view === "structure" ? null : (
        <Segmented large options={SWITCH} value={view} onChange={onView} testID="app-view-switch" />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    zIndex: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    overflow: "hidden",
    backgroundColor: BAR_GLASS,
  },
  line: { position: "absolute", left: 0, right: 0, bottom: 0, height: 1, backgroundColor: COLORS.line },
  glass: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
  },
  glassOn: { backgroundColor: COLORS.surface2 },
  okDot: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: 2,
    borderColor: COLORS.surface,
    backgroundColor: OK_DOT,
  },
  name: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  nameWords: { fontFamily: FONTS.semibold, fontSize: 18, lineHeight: 24, color: COLORS.ink },
  right: { flexDirection: "row", gap: 8 },
  big: {
    marginTop: 8,
    fontFamily: FONTS.semibold,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.6,
    color: COLORS.ink,
  },
});
