// Tabs as words on a hairline: each its label and, quieter beside it, its count ("Expenses 24"). The chosen one is ink
// with an ink underline, the rest grey. Scrolls sideways when the words outgrow the row (large text).
import { ScrollView, StyleSheet, View } from "react-native";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { SPACE, TEXT, useInk, WIDGET } from "@/ui/tokens";

export type UnderlineTab<T extends string> = { id: T; label: string; count?: number };

export function UnderlineTabs<T extends string>({
  tabs,
  value,
  onChange,
  accessibilityLabel,
  testID,
}: {
  tabs: readonly UnderlineTab<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const ink = useInk();
  return (
    <View style={[styles.frame, { borderBottomColor: ink.line }]} testID={testID ?? "underline-tabs"}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        accessibilityLabel={accessibilityLabel}
        contentContainerStyle={styles.row}
      >
        {tabs.map((t) => {
          const on = t.id === value;
          return (
            <PressableScale
              key={t.id}
              onPress={() => {
                if (!on) onChange(t.id);
              }}
              feedback="opacity"
              haptic={on ? undefined : "selection"}
              accessibilityRole="tab"
              accessibilityLabel={t.count != null ? `${t.label}, ${t.count}` : t.label}
              accessibilityState={{ selected: on }}
              style={styles.tab}
              testID={`tab-${t.id}`}
            >
              <View style={styles.words}>
                <Text tone={on ? "ink" : "ink3"} style={TEXT.label} numberOfLines={1}>
                  {t.label}
                </Text>
                {t.count != null ? (
                  <Text tone="ink3" tabular style={styles.count} numberOfLines={1}>
                    {t.count}
                  </Text>
                ) : null}
              </View>
              {on ? <View style={[styles.underline, { backgroundColor: ink.ink }]} testID={`tab-${t.id}-on`} /> : null}
            </PressableScale>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderBottomWidth: StyleSheet.hairlineWidth },
  row: { gap: SPACE.lg },
  tab: { height: WIDGET.grid.tabHeight, justifyContent: "center" },
  words: { flexDirection: "row", alignItems: "baseline", gap: SPACE.xs },
  count: { ...TEXT.label, fontFamily: TEXT.caption.fontFamily },
  underline: { position: "absolute", left: 0, right: 0, bottom: 0, height: WIDGET.grid.tabUnderline },
});
