// Page heads: the native header's material and type for the stacks that keep one, Notifications' Pick a day (board v103:
// no gear there, Settings is Home's profile button), and the title Notifications and Settings draw in the page as an
// app page does (PAGE_TITLE, PageHead; board v120 round 93).
import { type NativeStackNavigationOptions, useRouter } from "expo-router";
import { Platform, StyleSheet, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { label } from "@/ui/copy";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { FONTS, TEXT, useInk, useTheme } from "@/ui/tokens";

/**
 * A native large title in the app's type, for a stack that keeps one (a template's page): the Large Title role, 34 pt
 * (the system sets its 41 pt line).
 */
export const LARGE_TITLE = { fontFamily: TEXT.largeTitle.fontFamily, fontSize: TEXT.largeTitle.fontSize };

/**
 * A page's title drawn in the page, left, scrolling with it (board v120 round 93: `.n-top .t-display` = `.aname`):
 * 700 28/34 at -0.56, as an app page's name (features/app/TemplateBar.tsx) and Templates' title. Notifications and
 * Settings draw theirs with it, with no native header.
 */
export const PAGE_TITLE = { fontFamily: FONTS.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.56 } as const;

/**
 * The header material every tab and pushed native Stack spreads into its `screenOptions` (04-DESIGN-SYSTEM.md: native
 * headers, never a custom `header`). A large-title header on iOS is translucent with a clear background, and without a
 * blur effect its collapsed (scrolled) bar shows the content under it faintly through. The system chrome material blurs
 * that content out instead, and turns opaque on its own under Reduce Transparency. The blur is the scrolled bar's
 * alone: at the top edge (the large title showing) the bar stays clear, since a material there hides the large title
 * on iOS 27 (an empty grey band where the title should be). iOS 26's top scroll edge effect would layer over the
 * material, so it is off. Android keeps its default opaque header.
 */
export const HEADER_MATERIAL: NativeStackNavigationOptions =
  Platform.OS === "ios"
    ? {
        headerBlurEffect: "systemChromeMaterial",
        headerLargeStyle: { backgroundColor: "transparent" },
        headerLargeTitleStyle: LARGE_TITLE,
        scrollEdgeEffects: { top: "hidden" },
      }
    : {};

/**
 * A stack header's static title ("Delete Account"): title case on iOS, sentence case on Android (ui/copy.ts). Only for
 * the app's own copy: a header showing an app's or a template's name sets it as is.
 */
export function headerTitle(text: string): string {
  return label(text);
}

/** The board's calendar (`I.cal`), 20 pt at 1.7 on its 24 grid, in `color`. */
function CalendarGlyph({ color }: { color: string }) {
  return (
    <Svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <Rect x={3.5} y={5} width={17} height={15.5} rx={3.5} />
      <Path d="M3.5 10h17M8 3v4M16 3v4" />
    </Svg>
  );
}

/**
 * Notifications' one button, "Pick a day" (board v103 `.n-top .glassbtn`, round 79), beside its title (round 93): a
 * 44 pt circle on the soft grey with no glass and no shadow, as Home's profile and search buttons are, opening the
 * month popup (ui/DatePopup.tsx).
 */
export function PickDayButton({ onPress }: { onPress: () => void }) {
  const ink = useInk();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Pick a day"
      fill={{ rest: ink.surface, pressed: ink.surface2 }}
      style={styles.circle}
      testID="pick-day-button"
    >
      <CalendarGlyph color={ink.ink} />
    </PressableScale>
  );
}

/**
 * A pushed page's head drawn in the page (board v120 round 93, `.topbar.tpl-hd` as Templates' page draws it): the 44 pt
 * round back button (the page's grey in light, the board's glass in dark, where the dark grey sinks into the page) and,
 * 12 on, the title in PAGE_TITLE, on one 44 pt row that scrolls with the page. Settings' first screen has nothing below
 * it in its own stack: Back returns to the tabs, or opened cold (a deep link) to Apps, so it is never a dead end. A
 * page that isn't a route (a row's page, round 96) says what its Back does (`onBack`).
 */
export function PageHead({ title, onBack, testID }: { title: string; onBack?: () => void; testID: string }) {
  const nav = useRouter();
  const theme = useTheme();
  return (
    <View style={styles.head} testID={testID}>
      <PressableScale
        onPress={onBack ?? (() => (nav.canGoBack() ? nav.back() : nav.replace("/apps")))}
        accessibilityRole="button"
        accessibilityLabel="Back"
        style={[styles.circle, { backgroundColor: theme.dark ? theme.glassFill : theme.ink.surface }]}
        testID={`${testID}-back`}
      >
        <Icon name="back" size={20} tone="ink" strokeWidth={2} />
      </PressableScale>
      <Text style={[styles.title, { color: theme.ink.ink }]} accessibilityRole="header" numberOfLines={1}>
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  // `.topbar.tpl-hd` (round 68): the back button and the title on one 44 pt row, 12 apart, 4 down.
  head: { flexDirection: "row", alignItems: "center", gap: 12, height: 44, marginTop: 4 },
  title: { flexShrink: 1, ...PAGE_TITLE },
});
