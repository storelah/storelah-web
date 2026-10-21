// A thin progress bar: ink (or the bad red) on the hairline grey, filled to value ÷ max.
import { StyleSheet, View } from "react-native";

import { useInk, WIDGET } from "@/ui/tokens";

export function progressRatio(value: number, max: number): number {
  if (!(max > 0) || !Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value / max));
}

export function ProgressBar({
  value,
  max,
  height = WIDGET.progress.height,
  tone = "ink",
  testID,
}: {
  value: number;
  max: number;
  height?: number;
  tone?: "ink" | "bad";
  testID?: string;
}) {
  const ink = useInk();
  const ratio = progressRatio(value, max);
  return (
    <View
      style={[styles.track, { height, borderRadius: height / 2, backgroundColor: ink.line }]}
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(ratio * 100) }}
      testID={testID ?? "progress-bar"}
    >
      <View
        testID="progress-fill"
        style={[
          styles.fill,
          { width: `${ratio * 100}%`, borderRadius: height / 2, backgroundColor: tone === "bad" ? ink.bad : ink.ink },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { overflow: "hidden" },
  fill: { height: "100%" },
});
