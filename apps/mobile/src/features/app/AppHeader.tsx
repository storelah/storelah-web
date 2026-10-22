// The top of an app page (web AppHeader.tsx), as the templates mock draws it: one fixed native bar with "‹ Apps" on the
// left (the stack's back button, headerBackTitle), the app's name centred, and the Settings button (a gear) on the
// right, which opens the app's Settings view and, tapped there, goes back to the Overview. Data has its own button
// beside the dock (features/shell/FloatingTabBar.tsx DockSideButton). The cards start straight under the bar. The name
// in the bar is where an entry filed into this app flies to after a capture. The app's description ("About") and its
// colour ("App Colour", for a writable session) head its Settings view (AppAbout).
import { StyleSheet, View } from "react-native";

import { BinTarget } from "@/features/capture/BinTarget";
import type { AppBundle } from "@/lib/api/queries/apps";
import { label } from "@/ui/copy";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

import { AppAppearance } from "./AppAppearance";

/** The bar's centred title (`app-bar`, what a flow waits for): the app's name, the target a filed capture flies into. */
export function BarTitle({ app }: { app: Pick<AppBundle["app"], "slug" | "name"> }) {
  return (
    <View testID="app-bar">
      <BinTarget slug={app.slug}>
        <Text variant="heading" numberOfLines={1} accessibilityRole="header" testID="app-bar-title">
          {app.name}
        </Text>
      </BinTarget>
    </View>
  );
}

/**
 * The Settings button in the bar: the app's Settings view, or back to the Overview from it. No fill of its own: the
 * bar draws its buttons' glass, as it draws the back button's.
 */
export function SettingsButton({ on, onPress }: { on: boolean; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={on ? "Back to overview" : "Settings"}
      accessibilityHint={on ? undefined : "This app's colour, tables and components"}
      accessibilityState={{ selected: on }}
      testID="app-settings-button"
      style={styles.button}
    >
      <Icon name="settings" size={22} tone="ink" strokeWidth={on ? 2 : 1.7} />
    </PressableScale>
  );
}

/**
 * What heads the Settings view: the app's description ("About", when it has one) and its colour ("App Colour", for a
 * writable session). Nothing when it has neither.
 */
export function AppAbout({ app, canEdit }: { app: AppBundle["app"]; canEdit: boolean }) {
  const description = app.description.trim();
  if (!description && !canEdit) return null;
  return (
    <View testID="app-header" style={styles.header}>
      {description ? (
        <View style={styles.section} testID="app-about">
          <Text variant="heading">About</Text>
          <Text tone="ink2">{description}</Text>
        </View>
      ) : null}
      {canEdit ? (
        <View style={styles.section} testID="app-colour">
          <Text variant="heading">{label("App Colour")}</Text>
          <AppAppearance app={app} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: SPACE.lg },
  section: { gap: SPACE.sm },
  button: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
  },
});
