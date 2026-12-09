// The app page's band on a fixed template (board v93 `.apage.app-hd .abar`, rounds 48 to 50, 53 and 58 to 66): one
// block in the app's palette from the top of the screen, its darkest step with the other four rippling in from its
// top-right corner, holding one 44 pt row 4 under the status bar: a round glass back button, the app's name (28/34,
// white) and a glass "+" that opens the app's Settings hub and turns into × while it's open. Under the row, the page
// dots, one per app in the shelf's order (`AppDots`). It stays over the page as it scrolls, its colour turning to the
// palette's glass with a hairline under it once the page has moved. Under the band, on the white page, the "Overview |
// Data" switch (`TemplatePageHead`).
//
// An app whose look has no header (none today) draws the same band in the page's bar glass with ink words.
import { BlurView } from "expo-blur";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BinTarget } from "@/features/capture/BinTarget";
import { TourSpot } from "@/features/onboarding/spots";
import { Segmented } from "@/renderer/blocks/Segmented";
import { Icon, type IconName } from "@/ui/Icon";
import { PaletteRings } from "@/ui/PaletteRings";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import {
  COLORS,
  FONTS,
  InkProvider,
  ON_PAPER,
  RINGS,
  useLook,
  useTheme,
  useThemedStyles,
  type ThemeLook,
} from "@/ui/tokens";

import type { OpenedFrom } from "./AppPage";
import { AppDots } from "./AppDots";
import type { PageApp } from "./pages";

/**
 * The band's measures (`.abar`: 58 from the phone's top, a 44 row, 20 under it with the dots, 12 without): its row
 * 4 under the status bar, level with Home's and Notifications' first button (round 40), the dots' 22 pt row 2 into
 * the row's foot.
 */
export const BAND = { above: 4, row: 44, gap: 12, belowDots: 20, below: 12, dotsRow: 22 } as const;

/** The band's height under the status bar: with the page dots, or without (Settings, one app). */
export function bandBody(dots: boolean): number {
  return BAND.above + BAND.row + (dots ? BAND.belowDots : BAND.below);
}

/** How tall the band is, from the top of the screen. */
export const useTemplateBarHeight = (dots = false) => useSafeAreaInsets().top + bandBody(dots);

/** The page has moved under the band once it's scrolled past this. */
const MOVED = 1;

/**
 * A glass button's icon. On the app's colour the glass is a frosted white in both schemes, so its icon keeps the light
 * page's near-black ink there (board v103 `.apage.app-hd .abar .glassbtn`), never the dark page's light ink.
 */
function GlassIcon({ name, onPaper }: { name: IconName; onPaper: boolean }) {
  const icon = <Icon name={name} size={20} tone="ink" />;
  return onPaper ? <InkProvider dark={false}>{icon}</InkProvider> : icon;
}

/** The app's name in the band (`.aname`): 700 28/34, −0.56. */
const NAME = { fontFamily: FONTS.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.56 } as const;

export function TemplateBar({
  slug,
  name,
  settings,
  scrollY,
  pages,
  onBack,
  onSettings,
  onPage,
  openedFrom = "home",
}: {
  slug: string;
  name: string;
  /** The Settings hub is open: the "+" reads ×, and the dots go. */
  settings: boolean;
  scrollY: SharedValue<number>;
  /** The apps the page swipes between, in the shelf's order (the dots); one or none draws none. */
  pages: readonly PageApp[];
  onBack: () => void;
  onSettings: () => void;
  /** A dot: that app's page. */
  onPage: (slug: string) => void;
  /** Where the page was opened, which its back goes back to: VoiceOver names it ("Back to Notifications"). */
  openedFrom?: OpenedFrom;
}) {
  const { top } = useSafeAreaInsets();
  const theme = useTheme();
  const themed = useThemedStyles(makeThemed);
  const look = useLook();
  const hd = look.header;
  const { steps, glass: glassShare } = look.palette;
  const dots = !settings && pages.length > 1 && pages.some((p) => p.slug === slug);
  // The band's colour at rest, its glass (`--hd-glass`: 92 or 94% of it over the blur) once the page has moved.
  const ground = useAnimatedStyle(
    () => ({ opacity: withTiming(scrollY.get() >= MOVED ? glassShare : 1, { duration: 120 }) }),
    [glassShare],
  );
  const moved = useAnimatedStyle(() => ({ opacity: withTiming(scrollY.get() >= MOVED ? 1 : 0, { duration: 120 }) }));
  const glass = hd ? styles.glassOnPaper : themed.glass;
  return (
    <View
      style={[
        styles.band,
        hd ? styles.bandOnPaper : themed.band,
        { paddingTop: top + BAND.above, height: top + bandBody(dots) },
      ]}
      testID="app-bar"
    >
      <BlurView intensity={40} tint={theme.dark ? "dark" : "light"} style={StyleSheet.absoluteFill} />
      {hd ? (
        <Animated.View
          style={[StyleSheet.absoluteFill, { backgroundColor: steps[0] }, ground]}
          testID="app-bar-paper"
        />
      ) : null}
      {hd ? <PaletteRings colors={steps.slice(1)} radii={RINGS.header} testID="app-bar-rings" /> : null}
      <Animated.View style={[styles.line, hd ? styles.lineOnPaper : themed.line, moved]} />
      <View style={styles.row}>
        {/* The first open's guide points at it: "Go back" (features/onboarding/spots.tsx). */}
        <TourSpot name={`app-back:${slug}`}>
          <PressableScale
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel={openedFrom === "notifications" ? "Back to Notifications" : "Back to Home"}
            style={[styles.glass, glass]}
            testID="app-back"
          >
            <GlassIcon name="back" onPaper={hd} />
          </PressableScale>
        </TourSpot>
        <BinTarget slug={slug} style={styles.nameBox}>
          <Text
            style={[styles.name, hd ? styles.onPaper : themed.name]}
            numberOfLines={1}
            accessibilityRole="header"
            testID="app-bar-title"
          >
            {name}
          </Text>
        </BinTarget>
        <PressableScale
          onPress={onSettings}
          accessibilityRole="button"
          accessibilityLabel={settings ? "Close" : `Add to ${name}`}
          accessibilityState={{ selected: settings }}
          style={[styles.glass, glass]}
          testID="app-settings-button"
        >
          <GlassIcon name={settings ? "close" : "add"} onPaper={hd} />
        </PressableScale>
      </View>
      {dots ? <AppDots pages={pages} slug={slug} onPage={onPage} light={hd} /> : null}
    </View>
  );
}

const SWITCH = [
  { value: "overview", label: "Overview" },
  { value: "data", label: "Data" },
] as const;

/**
 * What heads the page under the band, on the white page: the "Overview | Data" switch (`.apage .seg2.pg-seg`), and
 * nothing on Settings, where the band's × goes back.
 */
export function TemplatePageHead({
  view,
  onView,
}: {
  view: "overview" | "data" | "structure";
  onView: (view: "overview" | "data") => void;
}) {
  if (view === "structure") return null;
  return <Segmented large page options={SWITCH} value={view} onChange={onView} testID="app-view-switch" />;
}

const styles = StyleSheet.create({
  band: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    zIndex: 6,
    paddingHorizontal: 16,
    overflow: "hidden",
  },
  bandOnPaper: { backgroundColor: "transparent" },
  row: { height: BAND.row, flexDirection: "row", alignItems: "center", gap: BAND.gap },
  line: { position: "absolute", left: 0, right: 0, bottom: 0, height: 1 },
  lineOnPaper: { backgroundColor: ON_PAPER.line },
  // `.abar .glassbtn`: 44 square, radius 12.
  glass: {
    width: BAND.row,
    height: BAND.row,
    borderRadius: 12,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
  },
  // On the app's colour: a frosted white with a soft drop, the icons dark.
  glassOnPaper: { backgroundColor: ON_PAPER.glass, boxShadow: ON_PAPER.glassDrop },
  nameBox: { flex: 1, minWidth: 0 },
  name: NAME,
  onPaper: { color: COLORS.paperInk },
});

// Colour only, one set per scheme (useThemedStyles), for the band with no header colour: the page's bar glass, its
// hairline once scrolled, the soft grey glass buttons and the name in the page's ink.
const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    band: { backgroundColor: t.barGlass },
    line: { backgroundColor: t.ink.line },
    glass: { backgroundColor: t.ink.surface },
    name: { color: t.ink.ink },
  });
