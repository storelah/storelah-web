// `title`: the card's name, with its info icon when a tap explains it (`poc.html` `.ctitle`, `.info-btn`). The icon
// stays grey (`.info-btn`: `--ink-3`, the secondary words' grey in either scheme): what it opens sits over the page in a sheet.
import { Pressable, StyleSheet, View } from "react-native";

import { plainText } from "@storelah/shared/blocks/bind";

import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { InfoGlyph } from "./icons";
import { useCardText } from "./look";

type Action = { do?: string; state?: string };

export function TitleBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const { run, slug } = useTree();
  const card = useCardText();
  const quiet = useTheme().secondaryText;
  // A template's preview has no app behind it, and nothing there explains itself on tap (`poc.html` dailyCard).
  const info = slug ? (node.info as Action[] | undefined) : undefined;
  const [open] = useStateValue(info?.find((a) => a.do === "toggle")?.state);
  return (
    <View style={styles.row}>
      <Text style={card.title}>{plainText(String(node.text ?? ""), scope)}</Text>
      {info ? (
        <Pressable
          testID={`${node.id}-info`}
          accessibilityRole="button"
          accessibilityLabel="How this is worked out"
          accessibilityState={{ expanded: !!open }}
          onPress={() => run(info, scope)}
          hitSlop={6}
          style={styles.info}
        >
          <InfoGlyph color={quiet} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 22 },
  info: { width: 32, height: 32, marginVertical: -5, alignItems: "center", justifyContent: "center" },
});
