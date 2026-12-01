// Header buttons: Notifications' Pick a day (board v103: no gear there, Settings is Home's profile button), and the
// stacks pushed over the tabs (Settings, Templates) lead with BackToTabs.
import { type NativeStackNavigationOptions, router, useRouter } from "expo-router";
import { Platform, StyleSheet } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { LINKS } from "@/lib/links";
import { label } from "@/ui/copy";
import { Icon, type IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { DARK_INK, HOME, TEXT, useInk } from "@/ui/tokens";

/**
 * A large title in the app's type (Notifications, Settings, Voice): the Large Title role, 34 pt (the system sets its
 * 41 pt line), as Home's, an app page's and Templates' titles are drawn.
 */
export const LARGE_TITLE = { fontFamily: TEXT.largeTitle.fontFamily, fontSize: TEXT.largeTitle.fontSize };

/**
 * The header material every tab and pushed native Stack spreads into its `screenOptions` (04-DESIGN-SYSTEM.md: native
 * headers, never a custom `header`). A large-title header on iOS is translucent with a clear background, and without a
 * blur effect its collapsed (scrolled) bar shows the content under it faintly through. The system chrome material blurs
 * that content out instead, and turns opaque on its own under Reduce Transparency. The blur is the scrolled bar's
 * alone: at the top edge (the large title showing) the bar stays clear, since a material there hides the large title
 * on iOS 27 (an empty grey band where "Settings" or "Notifications" should be). iOS 26's top scroll edge effect would layer over
 * the material, so it is off. Android keeps its default opaque header.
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
 * HEADER_MATERIAL on a dark ground (Notifications, Settings): the dark chrome material once scrolled, white titles and
 * tint, and Android's opaque header in the ground's own black. On iOS the bar itself is drawn dark (the app is
 * light-only), so its glass buttons are the dark glass the system draws on a dark ground, not a light glass that reads
 * as a grey slab on black.
 *
 * On iOS the bar is also transparent, with the page drawn under it, for every title size. A large title gets that on its
 * own, but a standard title ("Delete Account") would otherwise get an opaque bar in the navigation theme's light card
 * colour with the page starting below it: a light band behind a white title, the back glass turning light over it.
 * Transparent, the black page shows through at the top edge and the dark material blurs it once scrolled, as under a
 * large title. Its hairline stays for the scrolled bar, as a large title's does.
 */
export const HEADER_MATERIAL_DARK: NativeStackNavigationOptions = {
  ...HEADER_MATERIAL,
  headerTintColor: DARK_INK.ink,
  headerTitleStyle: { color: DARK_INK.ink },
  headerLargeTitleStyle: { ...LARGE_TITLE, color: DARK_INK.ink },
  ...(Platform.OS === "ios"
    ? {
        headerBlurEffect: "systemChromeMaterialDark",
        headerTransparent: true,
        headerShadowVisible: true,
        unstable_nativeProps: { headerConfig: { experimental_userInterfaceStyle: "dark" } },
      }
    : { headerStyle: { backgroundColor: HOME.band } }),
};

/**
 * A stack header's static title ("Delete Account"): title case on iOS, sentence case on Android (ui/copy.ts). Only for
 * the app's own copy: a header showing an app's or a template's name sets it as is.
 */
export function headerTitle(text: string): string {
  return label(text);
}

/** A 44pt icon button for a stack header (the gear here). */
export function HeaderButton({
  icon,
  label,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      style={styles.button}
    >
      <Icon name={icon} size={24} />
    </PressableScale>
  );
}

const openSettings = () => router.push(LINKS.settings);

/** Android's gear (iOS draws the system's own, SETTINGS_HEADER). */
export function SettingsButton() {
  return <HeaderButton icon="settings" label="Settings" onPress={openSettings} />;
}

/**
 * The gear at the right of Notifications' header. On iOS it is a system bar button, the same component as the back
 * button beside an app's name: the same 44pt glass, the same press (the glass lifts under the finger), and the system's
 * gear symbol to match the back chevron's. Elsewhere it is SettingsButton.
 */
export const SETTINGS_HEADER: NativeStackNavigationOptions = {
  headerRight: () => <SettingsButton />,
  ...(Platform.OS === "ios"
    ? {
        unstable_headerRightItems: () => [
          { type: "button", label: "Settings", icon: { type: "sfSymbol", name: "gearshape" }, onPress: openSettings },
        ],
      }
    : {}),
};

const openDayPicker = () => router.push("/pick-day");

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
 * Notifications' one header button, "Pick a day" (board v103 `.n-top .glassbtn`, round 79): a 44 pt circle on the soft
 * grey with no glass and no shadow, as Home's profile and search buttons are, opening the day picker sheet
 * (app/pick-day.tsx).
 */
export function PickDayButton() {
  const ink = useInk();
  return (
    <PressableScale
      onPress={openDayPicker}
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
 * Notifications' header button (board v103): Pick a day only. The board has no gear: Settings is Home's profile button
 * (features/home/ProfileButton.tsx). On iOS it is a custom bar item with the shared glass hidden, so the circle is drawn
 * as it is on the board; elsewhere the header's right view.
 */
export const NOTIFICATIONS_HEADER: NativeStackNavigationOptions = {
  headerRight: () => <PickDayButton />,
  ...(Platform.OS === "ios"
    ? {
        unstable_headerRightItems: () => [{ type: "custom", element: <PickDayButton />, hidesSharedBackground: true }],
      }
    : {}),
};

/**
 * The back button of a stack pushed over the tabs: its first screen has nothing below it in its own stack, so it draws
 * this to return to the tabs. Opened cold (a deep link) there is nothing to go back to: it goes to Apps instead, so the
 * screen is never a dead end.
 */
export function BackToTabs() {
  const nav = useRouter();
  return (
    <HeaderButton icon="back" label="Back" onPress={() => (nav.canGoBack() ? nav.back() : nav.replace("/apps"))} />
  );
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
});
