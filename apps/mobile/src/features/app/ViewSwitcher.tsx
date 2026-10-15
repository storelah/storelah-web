// The app page's views as a row of chips (web AppView.tsx): Overview, My data, Recordings, Settings. The view lives
// in the route (`?view=`), so a deep link opens on it. The chips take the app's colour; switching is a peer change
// used many times a day, so it does not animate (the press feedback and a selection tick are the response).
import { ScrollView, StyleSheet } from "react-native";

import { APP_VIEW_LABELS, APP_VIEWS, type AppViewName } from "@storelah/shared/app/views";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE, useAppTheme } from "@/ui/tokens";

/** `?view=` as one of the views; anything else (missing, unknown, repeated) is the overview, as on the web. */
export function parseView(raw: string | string[] | undefined): AppViewName {
  return APP_VIEWS.find((v) => v === raw) ?? "overview";
}

export function ViewSwitcher({ value, onChange }: { value: AppViewName; onChange: (view: AppViewName) => void }) {
  const theme = useAppTheme();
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
            style={[styles.chip, { backgroundColor: on ? theme.accent : COLORS.surface }]}
          >
            <Text variant="label" system style={{ color: on ? theme.accentInk : COLORS.ink2 }}>
              {APP_VIEW_LABELS[v]}
            </Text>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroller: { marginHorizontal: -SPACE.md, flexGrow: 0 },
  row: { paddingHorizontal: SPACE.md, gap: SPACE.sm },
  chip: {
    minHeight: 44,
    paddingHorizontal: SPACE.md,
    justifyContent: "center",
    borderRadius: RADII.pill,
    borderCurve: "continuous",
  },
});
