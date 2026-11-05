import { useSharedValue } from "react-native-reanimated";

import { GlassOrb } from "@/features/capture/GlassOrb";

/** The mic before the dock is there to record: the same glass, its bars at rest. The button around it carries the label. */
export function StaticOrb({ size }: { size: number }) {
  const silent = useSharedValue(0);
  return <GlassOrb size={size} level={silent} />;
}
