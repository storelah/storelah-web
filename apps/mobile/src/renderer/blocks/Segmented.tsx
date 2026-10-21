// A segmented control (Today / Upcoming / Done): a grey well with the chosen segment raised in white.
import { StyleSheet, View } from "react-native";

import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { TEXT, useInk, WIDGET } from "@/ui/tokens";

export type SegmentedOption<T extends string> = { value: T; label: string };

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  testID,
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  testID?: string;
}) {
  const ink = useInk();
  return (
    <View style={[styles.well, { backgroundColor: ink.surface }]} accessibilityRole="tablist" testID={testID ?? "segmented"}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <PressableScale
            key={o.value}
            onPress={() => {
              if (!on) onChange(o.value);
            }}
            accessibilityRole="tab"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on }}
            feedback="opacity"
            haptic={on ? undefined : "selection"}
            style={[styles.segment, on ? [styles.on, { backgroundColor: ink.bg, borderColor: ink.line }] : null]}
            testID={`segment-${o.value}`}
          >
            <Text tone={on ? "ink" : "ink2"} style={TEXT.label} numberOfLines={1}>
              {o.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  well: {
    flexDirection: "row",
    height: WIDGET.segmented.height,
    padding: WIDGET.segmented.pad,
    borderRadius: WIDGET.segmented.radius,
    borderCurve: "continuous",
  },
  segment: { flex: 1, alignItems: "center", justifyContent: "center", borderRadius: WIDGET.segmented.innerRadius },
  on: { borderWidth: StyleSheet.hairlineWidth },
});
