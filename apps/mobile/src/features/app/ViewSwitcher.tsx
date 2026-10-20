// The app page's views as a row of glass tabs (web AppView.tsx): Overview, My data, Recordings, Settings. The view
// lives in the route (`?view=`), so a deep link opens on it. Every tab is a pill of light glass (GlassSurface); the
// selected one has a slightly stronger grey glass and a bold dark label, the rest a muted regular one; no colour,
// never a solid fill. Switching is a
// peer change used many times a day, so it does not animate (the press feedback and a selection tick are the response).
import { ScrollView, StyleSheet } from "react-native";

import { APP_VIEW_LABELS, APP_VIEWS, type AppViewName } from "@storelah/shared/app/views";

import { GLASS_BLEED, GlassSurface } from "@/ui/GlassSurface";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { RADII, SPACE } from "@/ui/tokens";

/** `?view=` as one of the views; anything else (missing, unknown, repeated) is the overview, as on the web. */
export function parseView(raw: string | string[] | undefined): AppViewName {
  return APP_VIEWS.find((v) => v === raw) ?? "overview";
}

export function ViewSwitcher({ value, onChange }: { value: AppViewName; onChange: (view: AppViewName) => void }) {
  return (
    // Scrolls sideways at large text sizes rather than wrapping; bleeds to the screen edges like the web row.
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel="View"
      style={styles.scroller}
      contentContainerStyle={styles.row}
    >
      {APP_VIEWS.map((v) => {
        const on = v === value;
        return (
          <PressableScale
            key={v}
            onPress={() => {
              if (!on) onChange(v);
            }}
            accessibilityRole="tab"
            accessibilityLabel={APP_VIEW_LABELS[v]}
            accessibilityState={{ selected: on }}
            haptic={on ? undefined : "selection"}
            testID={`app-view-${v}`}
          >
            <GlassSurface selected={on} style={styles.chip} testID={`app-view-${v}-glass`}>
              <Text variant="label" system tone={on ? "ink" : "ink3"} style={on ? styles.on : styles.off}>
                {APP_VIEW_LABELS[v]}
              </Text>
            </GlassSurface>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // The vertical padding leaves room for the glass's rim and shadow, which a ScrollView would otherwise clip flat at
  // the pill's own height; the matching negative margin keeps the page layout where it was.
  scroller: { marginHorizontal: -SPACE.md, marginVertical: -GLASS_BLEED, flexGrow: 0 },
  row: { paddingHorizontal: SPACE.md, paddingVertical: GLASS_BLEED, gap: SPACE.sm },
  chip: {
    minHeight: 44,
    paddingHorizontal: SPACE.md,
    justifyContent: "center",
    borderRadius: RADII.pill,
    borderCurve: "continuous",
  },
  // Bolder than the rest (the system label is 600).
  on: { fontWeight: "700" },
  off: { fontWeight: "500" },
});
