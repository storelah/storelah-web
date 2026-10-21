// The top of an app page (web AppHeader.tsx), as the templates mock draws it: one fixed native bar with "‹ Apps" on the
// left (the stack's back button, headerBackTitle), the app's name centred, and the palette button on the right. The
// cards start straight under the bar. The view switcher (Overview, My data, Recordings, Settings) lives in the palette
// button's menu, with the app's colour and, for an app with one, its description: one button, as the mock has, and
// every view still a tap away. The name in the bar is where an entry filed into this app flies to after a capture.
import { useRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";

import { APP_VIEW_LABELS, APP_VIEWS, type AppViewName } from "@storelah/shared/app/views";

import { BinTarget } from "@/features/capture/BinTarget";
import type { AppBundle } from "@/lib/api/queries/apps";
import { Icon, type IconName } from "@/ui/Icon";
import { FloatingMenu, type MenuItem, type WindowRect } from "@/ui/Menu";
import { FADE_IN, FADE_OUT } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

import { AppAppearance } from "./AppAppearance";

/** The bar's centred title: the app's name, the target a filed capture flies into. */
export function BarTitle({ app }: { app: Pick<AppBundle["app"], "slug" | "name"> }) {
  return (
    <BinTarget slug={app.slug}>
      <Text variant="heading" numberOfLines={1} accessibilityRole="header" testID="app-bar-title">
        {app.name}
      </Text>
    </BinTarget>
  );
}

/**
 * The palette button in the bar: opens the page's menu beside itself (where it is in the window). No fill of its own:
 * the bar draws its buttons' glass, as it draws the back button's.
 */
export function MenuButton({ open, onOpen }: { open: boolean; onOpen: (at: WindowRect) => void }) {
  const ref = useRef<View>(null);
  const press = () => {
    const node = ref.current;
    if (!node?.measureInWindow) return onOpen({ x: 0, y: 0, width: 0, height: 0 });
    node.measureInWindow((x, y, width, height) => onOpen({ x, y, width, height }));
  };
  return (
    <View ref={ref} collapsable={false}>
      <PressableScale
        onPress={press}
        accessibilityRole="button"
        accessibilityLabel="App options"
        accessibilityHint="Switches the view or changes the app's colour"
        accessibilityState={{ expanded: open }}
        testID="app-palette"
        style={styles.button}
      >
        <Icon name="palette" size={22} tone="ink" />
      </PressableScale>
    </View>
  );
}

const VIEW_ICONS: Record<AppViewName, IconName> = {
  overview: "apps",
  data: "text",
  recordings: "voice",
  structure: "settings",
};

/** The page's menu: its views (the one showing ticked), then the app's colour and its description. */
export function AppMenu({
  app,
  at,
  view,
  onView,
  onColour,
  onAbout,
  onClose,
}: {
  app: Pick<AppBundle["app"], "name">;
  at: WindowRect;
  view: AppViewName;
  onView: (view: AppViewName) => void;
  /** Shows the colour settings; absent for a read-only session. */
  onColour?: () => void;
  /** Shows the description; absent when the app has none. */
  onAbout?: () => void;
  onClose: () => void;
}) {
  const close = (run: () => void) => () => {
    onClose();
    run();
  };
  const items: MenuItem[] = APP_VIEWS.map((v) => ({
    label: APP_VIEW_LABELS[v],
    icon: v === view ? "check" : VIEW_ICONS[v],
    onPress: close(() => {
      if (v !== view) onView(v);
    }),
    testID: `app-view-${v}`,
  }));
  if (onColour) items.push({ label: "App Colour", icon: "palette", onPress: close(onColour), testID: "app-menu-colour" });
  if (onAbout) items.push({ label: "About", icon: "info", onPress: close(onAbout), testID: "app-menu-about" });
  return (
    <FloatingMenu
      anchor={at}
      onClose={onClose}
      backdropTestID="app-menu-backdrop"
      label={`${app.name} options`}
      items={items}
      testID="app-menu"
    />
  );
}

/**
 * What opens under the bar on request, above the cards: the description ("About") and the colour settings ("App
 * Colour"). Nothing at all when neither is open.
 */
export function AppHeader({
  app,
  about,
  paletteOpen,
}: {
  app: AppBundle["app"];
  about: boolean;
  paletteOpen: boolean;
}) {
  const description = app.description.trim();
  if (!(about && description) && !paletteOpen) return null;
  return (
    <View testID="app-header" style={styles.header}>
      {about && description ? (
        <Animated.View entering={FADE_IN} exiting={FADE_OUT}>
          <Text tone="ink2" testID="app-about">
            {description}
          </Text>
        </Animated.View>
      ) : null}
      {paletteOpen ? <AppAppearance app={app} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: SPACE.lg },
  button: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
  },
});
