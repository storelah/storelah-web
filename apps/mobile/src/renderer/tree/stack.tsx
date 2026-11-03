// `stack`: its children in a column. Blocks carry their own space above, as in the prototype, so no gap is the default.
import { View } from "react-native";

import { SPACE } from "@/ui/tokens";

import { Kids, type BlockProps } from "./bind";

const GAPS = { s: SPACE.xs, m: SPACE.sm, l: SPACE.md } as const;

export function StackBlock({ node }: BlockProps) {
  return (
    <View style={{ gap: GAPS[node.gap as keyof typeof GAPS] ?? 0 }}>
      <Kids kids={node.kids} />
    </View>
  );
}
