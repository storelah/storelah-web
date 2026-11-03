// `monthHeader`: the month on the left, ‹ › together on the right, and under the month its pill: the field that moves
// this month's start (`poc.html` `.msw`, `.cal-start`). With no pill, the month's dates are a tap detail on its name.
import { useContext, useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { plainText } from "@storelah/shared/blocks/bind";
import { dayMonth } from "@storelah/shared/money/ymd";

import { Text } from "@/ui/Text";
import { COLORS, FONTS } from "@/ui/tokens";

import { useBound, useTree, type BlockProps } from "./bind";
import { BackGlyph, ChevronDownGlyph, ChevronRightGlyph } from "./icons";
import { DOTTED } from "./look";
import { PagerStepContext } from "./pager";
import { useTip } from "./Tip";

type Pill = { text: string; tap: unknown };

function Arrow({
  label,
  on,
  onPress,
  testID,
  glyph,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  testID: string;
  glyph: (color: string) => React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !on }}
      disabled={!on}
      onPress={onPress}
      style={[styles.arrow, on ? null : styles.arrowOff]}
      testID={testID}
    >
      {glyph(on ? COLORS.ink : COLORS.ink3)}
    </Pressable>
  );
}

export function MonthHeaderBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const { run } = useTree();
  const pager = useContext(PagerStepContext);
  const showTip = useTip();
  const name = useRef<View>(null);
  const title = plainText(String(node.text ?? ""), scope);
  const pill = node.pill as Pill | undefined;
  const { from, to } = (scope.page ?? {}) as { from?: string; to?: string };
  const range = from && to ? `${dayMonth(from)} – ${dayMonth(to)}` : "";
  return (
    <View style={styles.row}>
      <View style={styles.month}>
        {pill ? (
          <>
            <Text style={styles.name} testID={`${node.id}-month`}>
              {title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${from && to ? `${dayMonth(from)} to ${dayMonth(to)}` : ""}, change the start`}
              onPress={() => run(pill.tap, scope)}
              style={styles.pill}
              testID={`${node.id}-pill`}
            >
              <Text style={styles.pillWords} tabular>
                {plainText(pill.text, scope)}
              </Text>
              <ChevronDownGlyph color={COLORS.brand} />
            </Pressable>
          </>
        ) : (
          <Pressable
            ref={name}
            collapsable={false}
            onPress={() => range && showTip(range, name.current)}
            testID={`${node.id}-month`}
          >
            <Text style={[styles.name, range ? DOTTED : null]}>{title}</Text>
          </Pressable>
        )}
      </View>
      {node.arrows && pager ? (
        <>
          <Arrow
            label="Earlier month"
            on={pager.canBack}
            onPress={() => pager.step(-1)}
            testID={`${node.id}-back`}
            glyph={(color) => <BackGlyph color={color} />}
          />
          <Arrow
            label="Later month"
            on={pager.canNext}
            onPress={() => pager.step(1)}
            testID={`${node.id}-next`}
            glyph={(color) => <ChevronRightGlyph color={color} />}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 6, alignItems: "flex-start", marginTop: 8 },
  month: { flex: 1, minWidth: 0, paddingTop: 6, alignItems: "flex-start" },
  name: { fontFamily: FONTS.semibold, fontSize: 18, lineHeight: 24, color: COLORS.ink },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 34,
    marginTop: 8,
    paddingLeft: 14,
    paddingRight: 12,
    borderRadius: 999,
    backgroundColor: COLORS.brandTint,
  },
  pillWords: { fontFamily: FONTS.medium, fontSize: 15, lineHeight: 20, color: COLORS.brand },
  arrow: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.bg,
  },
  arrowOff: { backgroundColor: "transparent", opacity: 0.45 },
});
