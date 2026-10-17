// Header buttons: Settings is the gear on Notifications (03-ARCHITECTURE.md), and the stacks pushed over the tabs (Build,
// Settings, Templates) lead with BackToTabs. Apps has its own folding "Build App +" (features/apps/BuildAppButton.tsx).
import { type NativeStackNavigationOptions, useRouter } from "expo-router";
import { Platform, StyleSheet } from "react-native";

import { LINKS } from "@/lib/links";
import { label } from "@/ui/copy";
import { Icon, type IconName } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { DARK_INK, HOME } from "@/ui/tokens";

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
        scrollEdgeEffects: { top: "hidden" },
      }
    : {};

/**
 * HEADER_MATERIAL on a dark ground (Notifications): the dark chrome material once scrolled, white titles and tint, and
 * Android's opaque header in the ground's own black.
 */
export const HEADER_MATERIAL_DARK: NativeStackNavigationOptions = {
  ...HEADER_MATERIAL,
  headerTintColor: DARK_INK.ink,
  headerTitleStyle: { color: DARK_INK.ink },
  headerLargeTitleStyle: { color: DARK_INK.ink },
  ...(Platform.OS === "ios"
    ? { headerBlurEffect: "systemChromeMaterialDark" }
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

export function SettingsButton() {
  const router = useRouter();
  return <HeaderButton icon="settings" label="Settings" onPress={() => router.push(LINKS.settings)} />;
}

/**
 * The back button of a stack pushed over the tabs: its first screen has nothing below it in its own stack, so it draws
 * this to return to the tabs. Opened cold (a deep link) there is nothing to go back to: it goes to Apps instead, so the
 * screen is never a dead end.
 */
export function BackToTabs() {
  const router = useRouter();
  return (
    <HeaderButton
      icon="back"
      label="Back"
      onPress={() => (router.canGoBack() ? router.back() : router.replace("/apps"))}
    />
  );
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
