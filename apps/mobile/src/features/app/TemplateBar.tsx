// The app page's chrome on a fixed template (`poc.html` SCREENS.app): a glass bar over the page with a round back button,
// the app's name once the big title has gone under it, and round Claude and Settings buttons; the big title and "Overview |
// Data" under it. Other apps keep the native bar.
//
// An app whose look has a header (To-do's and Expenses', `poc.html` v70 `.apage.app-hd`) draws it in its Home card's
// palette: from the top of the screen down through the big title and the switch, one block of the palette's darkest
// step with white words on it, the other four steps rippling in from the bar's top-right corner; its glass buttons a
// frosted white with dark icons; scrolled, the bar keeps a glass of the same colour with its rings, so the header still
// reads as one block. The "Overview | Data" track is the palette's own, so its white words read 4.5:1 on it.
import { BlurView } from "expo-blur";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";

import { mixHex } from "@storelah/shared/theme/chart";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { G, Rect } from "react-native-svg";

import { BinTarget } from "@/features/capture/BinTarget";
import { LINKS } from "@/lib/links";
import { Segmented } from "@/renderer/blocks/Segmented";
import { Icon } from "@/ui/Icon";
import { PaletteRings } from "@/ui/PaletteRings";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { BAR_GLASS, CLAUDE_MARK, COLORS, FONTS, OK_DOT, ON_PAPER, RINGS, TEXT, useLook } from "@/ui/tokens";
/**
 * The bar under the status bar (`.abar`, 52 under it): its 44 pt buttons 4 under the status bar, level with Home's and
 * Notifications' first button (round 40: every header's button at y 62), and 4 below them.
 */
const BAR_BODY = 44 + 8;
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
  const look = useLook();
  const hd = look.header;
  const { steps, glass: glassShare } = look.palette;
  const titled = useAnimatedStyle(() => ({
    opacity: withTiming(scrollY.get() >= TITLE_UNDER ? 1 : 0, { duration: 120 }),
  }));
  // The header's colour at rest, its glass (`poc.html` --hd-glass: 92 or 94% of it over the blur) once the big title
  // has gone under the bar.
  const ground = useAnimatedStyle(
    () => ({
      opacity: withTiming(scrollY.get() >= TITLE_UNDER ? glassShare : 1, { duration: 120 }),
    }),
    [glassShare],
  );
  const glass = hd ? styles.glassOnPaper : null;
  return (
    <View
      style={[styles.bar, hd ? styles.barOnPaper : null, { paddingTop: top, height: top + BAR_BODY }]}
      testID="app-bar"
    >
      <BlurView intensity={40} tint="light" style={StyleSheet.absoluteFill} />
      {hd ? (
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: steps[0] }, ground]}
          testID="app-bar-paper"
        />
      ) : null}
      {hd ? <PaletteRings colors={steps.slice(1)} radii={RINGS.header} testID="app-bar-rings" /> : null}
      <Animated.View style={[styles.line, hd ? styles.lineOnPaper : null, titled]} />
      <PressableScale
        onPress={() => (router.canGoBack() ? router.back() : router.navigate(LINKS.home))}
        accessibilityRole="button"
        accessibilityLabel="Back to Home"
        style={[styles.glass, glass]}
        testID="app-back"
      >
        <Icon name="back" size={20} tone="ink" strokeWidth={2} />
      </PressableScale>
      <Animated.View pointerEvents="none" style={[styles.name, { top: top + 10 }, titled]}>
        <BinTarget slug={slug}>
          <Text style={[styles.nameWords, hd ? styles.onPaper : null]} numberOfLines={1} testID="app-bar-title">
            {name}
          </Text>
        </BinTarget>
      </Animated.View>
      <View style={styles.right}>
        <PressableScale
          onPress={onClaude}
          accessibilityRole="button"
          accessibilityLabel={claudeOn ? "Claude connected" : "Connect Claude"}
          style={[styles.glass, glass]}
          testID="app-claude"
        >
          <ClaudeMark />
          {claudeOn ? (
            <View
              style={[styles.okDot, hd ? { borderColor: mixHex(COLORS.bg, steps[0], 0.8) } : null]}
              testID="app-claude-on"
            />
          ) : null}
        </PressableScale>
        <PressableScale
          onPress={onSettings}
          accessibilityRole="button"
          accessibilityLabel={settings ? "Back to overview" : "Settings"}
          accessibilityState={{ selected: settings }}
          style={[styles.glass, glass, settings ? (hd ? styles.glassOnPaperOn : styles.glassOn) : null]}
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

/**
 * The big title and, off Settings, the switch: what heads the page under the bar. In a look with a header, one block of
 * its palette's darkest step from the top of the screen (behind the bar) to 18 under the switch, reaching above it when
 * the page is pulled down. With something over it (`under`: the read-only notice), it starts under that instead, so
 * nothing covers it.
 */
export function TemplatePageHead({
  name,
  view,
  onView,
  under = false,
}: {
  name: string;
  view: "overview" | "data" | "structure";
  onView: (view: "overview" | "data") => void;
  under?: boolean;
}) {
  const look = useLook();
  const barHeight = useTemplateBarHeight();
  const title = (
    <Text style={[styles.big, look.header ? styles.onPaper : null]} accessibilityRole="header" testID="app-big-title">
      {name}
    </Text>
  );
  const toggle =
    view === "structure" ? null : (
      <Segmented
        large
        onPaper={look.header}
        track={look.header ? look.palette.track : undefined}
        options={SWITCH}
        value={view}
        onChange={onView}
        testID="app-view-switch"
      />
    );
  if (!look.header)
    return (
      <>
        {title}
        {toggle}
      </>
    );
  return (
    <View
      style={[
        styles.hero,
        { backgroundColor: look.palette.steps[0] },
        under ? null : { marginTop: -barHeight, paddingTop: barHeight },
      ]}
      testID="app-hero"
    >
      {under ? null : (
        <View pointerEvents="none" style={[styles.heroAbove, { backgroundColor: look.palette.steps[0] }]} />
      )}
      {title}
      {toggle}
    </View>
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
  // On the app's colour: a frosted white with a soft drop, the icons dark.
  barOnPaper: { backgroundColor: "transparent" },
  glassOnPaper: { backgroundColor: ON_PAPER.glass, boxShadow: ON_PAPER.glassDrop },
  glassOnPaperOn: { backgroundColor: ON_PAPER.glassOn },
  lineOnPaper: { backgroundColor: ON_PAPER.line },
  onPaper: { color: COLORS.paperInk },
  // `.app-hero`: 16 at the sides, 18 under the switch, 16 between the title and it; bled to the page's edges.
  hero: { marginHorizontal: -16, paddingHorizontal: 16, paddingBottom: 18, gap: 16 },
  heroAbove: { position: "absolute", left: 0, right: 0, top: -1000, height: 1000 },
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
  // `.t-display`: the Large Title, 34/41, 8 under the bar.
  big: { marginTop: 8, ...TEXT.largeTitle, color: COLORS.ink },
});
