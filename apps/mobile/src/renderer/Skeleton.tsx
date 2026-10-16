// The placeholder of one card while the overview's data loads (web Renderer `Skeleton`): the footprint of the card it
// stands in for, a short title bar and its view's lines, each shorter than the last. Hidden from assistive tech; the
// card's title is announced once its data arrives.
import { StyleSheet, View } from "react-native";

import { Skeleton } from "@/ui/Skeleton";
import { RADII, SPACE } from "@/ui/tokens";

import { ColorCard } from "./ColorCard";

/** Each line's width, as on the web: 90%, 76%, 62%, … */
export const lineWidth = (i: number) => `${Math.max(90 - i * 14, 20)}%` as const;

export function CardSkeleton({ lines = 3, testID }: { lines?: number; testID?: string }) {
  return (
    <ColorCard testID={testID} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={styles.body}>
        <Skeleton width={112} height={12} radius={RADII.pill} />
        {Array.from({ length: lines }, (_, i) => (
          <Skeleton key={i} width={lineWidth(i)} height={12} radius={RADII.pill} />
        ))}
      </View>
    </ColorCard>
  );
}

const styles = StyleSheet.create({
  body: { gap: SPACE.sm + SPACE.xs, paddingVertical: SPACE.xs },
});
