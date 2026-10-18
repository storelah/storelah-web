// The top of an app page (web AppHeader.tsx). The native header carries the back button, the app's name as a large
// title, and the palette button; under it sit the app's icon (for a writable session it opens the name and icon sheet,
// as the web's icon beside the title does) and its description (two lines, unfolding on tap), then the appearance
// panel while the palette is open. The icon is where an entry filed into this app flies to after a capture.
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { AppIcon } from "@/features/apps/AppIcon";
import { BinTarget } from "@/features/capture/BinTarget";
import type { AppBundle } from "@/lib/api/queries/apps";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, SPACE } from "@/ui/tokens";

import { AppAppearance } from "./AppAppearance";

const ICON = 52;

/** The palette button in the native header: opens and closes the appearance panel. */
export function PaletteButton({ open, onPress }: { open: boolean; onPress: () => void }) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="App colour"
      accessibilityHint={open ? "Hides the colour settings" : "Shows the colour settings"}
      accessibilityState={{ expanded: open }}
      testID="app-palette"
      style={[styles.palette, open && styles.paletteOn]}
    >
      <Icon name="palette" size={22} tone={open ? "ink" : "ink2"} />
    </PressableScale>
  );
}

export function AppHeader({
  app,
  paletteOpen,
  onEditIdentity,
}: {
  app: AppBundle["app"];
  paletteOpen: boolean;
  /** A writable session: the icon opens the name and icon sheet. */
  onEditIdentity?: () => void;
}) {
  const [about, setAbout] = useState(false);
  const description = app.description.trim();
  return (
    <View testID="app-header" style={styles.header}>
      <View style={styles.intro}>
        <BinTarget slug={app.slug}>
          {onEditIdentity ? (
            <PressableScale
              onPress={onEditIdentity}
              accessibilityRole="button"
              accessibilityLabel="Edit name and icon"
              testID="app-identity"
            >
              <AppIcon app={app} size={ICON} />
            </PressableScale>
          ) : (
            <AppIcon app={app} size={ICON} />
          )}
        </BinTarget>
        {description ? (
          <PressableScale
            onPress={() => setAbout((o) => !o)}
            accessibilityRole="button"
            accessibilityLabel={description}
            accessibilityHint={about ? "Shows less" : "Shows the whole description"}
            accessibilityState={{ expanded: about }}
            feedback="opacity"
            testID="app-about"
            style={styles.about}
          >
            <Text tone="ink2" numberOfLines={about ? undefined : 2} style={styles.grow}>
              {description}
            </Text>
            <View style={about ? styles.flipped : null}>
              <Icon name="chevronDown" size={18} tone="ink3" />
            </View>
          </PressableScale>
        ) : null}
      </View>
      {paletteOpen ? <AppAppearance app={app} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: SPACE.md },
  intro: { flexDirection: "row", alignItems: "center", gap: SPACE.md },
  about: { flex: 1, flexDirection: "row", alignItems: "center", gap: SPACE.xs, minHeight: 44 },
  grow: { flex: 1 },
  flipped: { transform: [{ rotate: "180deg" }] },
  palette: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  paletteOn: { backgroundColor: COLORS.surface },
});
