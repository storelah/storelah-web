// `row`: its children side by side.
import { View } from "react-native";

import { SPACE } from "@/ui/tokens";

import { Kids, type BlockProps } from "./bind";

const ALIGN = { start: "flex-start", between: "space-between", end: "flex-end" } as const;

export function RowBlock({ node }: BlockProps) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
        justifyContent: ALIGN[node.align as keyof typeof ALIGN] ?? "flex-start",
      }}
    >
      <Kids kids={node.kids} />
    </View>
  );
}
