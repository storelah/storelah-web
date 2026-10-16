// Line drawings for the onboarding steps, ported from the web's auth/StepArt.tsx (drawn still: the step's fade-in is
// the only motion). Decorative, hidden from assistive tech.
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Path, type PathProps } from "react-native-svg";

import { ART_SOFT, COLORS, RADII, SPACE } from "@/ui/tokens";

const stroke = (soft = false): PathProps => ({
  stroke: soft ? ART_SOFT : COLORS.ink,
  strokeWidth: soft ? 1.5 : 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  fill: "none",
});

const ART: Record<number, { d: string; soft?: boolean }[]> = {
  // Pick a template, say how you use it: a prompt bar being written into.
  1: [
    { d: "M38 44 H202 A18 18 0 0 1 202 80 H38 A18 18 0 0 1 38 44 Z", soft: true },
    { d: "M40 62 c5 -8 9 8 14 0 s9 -8 14 0 s9 8 14 0 s9 -8 14 0 s9 8 14 0 s9 -8 14 0" },
    { d: "M200 67 V57 M195 62 L200 57 L205 62" },
    { d: "M130 52 V72" },
  ],
  // Select your built app: three windows, one picked.
  2: [
    {
      d: "M30 40 H78 A6 6 0 0 1 84 46 V78 A6 6 0 0 1 78 84 H30 A6 6 0 0 1 24 78 V46 A6 6 0 0 1 30 40 Z M24 50 H84",
      soft: true,
    },
    {
      d: "M162 40 H210 A6 6 0 0 1 216 46 V78 A6 6 0 0 1 210 84 H162 A6 6 0 0 1 156 78 V46 A6 6 0 0 1 162 40 Z M156 50 H216",
      soft: true,
    },
    {
      d: "M96 34 H144 A6 6 0 0 1 150 40 V80 A6 6 0 0 1 144 86 H96 A6 6 0 0 1 90 80 V40 A6 6 0 0 1 96 34 Z M90 45 H150",
    },
    { d: "M100 56 H130 M100 64 H140 M100 72 H122", soft: true },
    { d: "M146 90 L146 110 L151 105 L156 115 L160 113 L155 103 L162 103 Z" },
  ],
  // Speak to your app: a microphone with sound waves.
  3: [
    { d: "M120 26 A12 12 0 0 1 132 38 V58 A12 12 0 0 1 108 58 V38 A12 12 0 0 1 120 26 Z" },
    { d: "M100 56 A20 20 0 0 0 140 56 M120 76 V90 M110 90 H130" },
    { d: "M152 44 Q160 58 152 72 M88 44 Q80 58 88 72", soft: true },
    { d: "M164 36 Q178 58 164 80 M76 36 Q62 58 76 80", soft: true },
  ],
  // Improve your app: a line that climbs, with a spark at the top.
  4: [
    { d: "M36 96 H204 M36 72 H204 M36 48 H204", soft: true },
    { d: "M44 88 L84 76 L116 82 L156 54 L188 42" },
    { d: "M204 14 Q206 24 216 26 Q206 28 204 38 Q202 28 192 26 Q202 24 204 14 Z" },
    { d: "M182 14 Q183 18 187 19 Q183 20 182 24 Q181 20 177 19 Q181 18 182 14 Z", soft: true },
  ],
};

const DOTS: [number, number][] = [
  [44, 88],
  [84, 76],
  [116, 82],
  [156, 54],
  [188, 42],
];

export function StepArt({ step }: { step: number }) {
  return (
    <View style={styles.frame} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg viewBox="0 0 240 120" width="100%" height={112}>
        {(ART[step] ?? []).map(({ d, soft }) => (
          <Path key={d} d={d} {...stroke(soft)} />
        ))}
        {step === 4
          ? DOTS.map(([cx, cy]) => (
              <Circle key={cx} cx={cx} cy={cy} r={3.5} fill={COLORS.bg} stroke={COLORS.ink} strokeWidth={2} />
            ))
          : null}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    height: 144,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACE.lg,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    backgroundColor: COLORS.surface,
  },
});
