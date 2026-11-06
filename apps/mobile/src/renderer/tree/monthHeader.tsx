// `monthHeader`: the month on the left, ‹ › together on the right, and under the month its pill: the field that moves
// this month's start (`poc.html` `.msw`, `.cal-start`). With no pill, the month's dates are a tap detail on its name.
//
// `size: "page"` is the pay month above a page of cards (`poc.html` pmHead): its eyebrow, the month set large with ⓘ
// beside it, ‹ › of 32 pt, and its dates under it as plain words with a ⌄.
import { useContext, useRef, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { plainText, type BindScope } from "@storelah/shared/blocks/bind";
import { dayMonth } from "@storelah/shared/money/ymd";

import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT } from "@/ui/tokens";

import { useBound, useStateValue, useTree, type BlockProps } from "./bind";
import { BackGlyph, ChevronDownGlyph, ChevronRightGlyph, InfoGlyph } from "./icons";
import { DOTTED } from "./look";
import { PagerStepContext, type PagerStep } from "./pager";
import { useTip } from "./Tip";

type Pill = { text: string; tap: unknown };
type Action = { do?: string; state?: string };

function Arrow({
  label,
  on,
  onPress,
  testID,
  page,
  glyph,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  testID: string;
  page: boolean;
  glyph: (color: string) => ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !on }}
      disabled={!on}
      onPress={onPress}
      style={[styles.arrow, page ? styles.pageArrow : null, on ? null : styles.arrowOff]}
      testID={testID}
    >
      {glyph(on ? COLORS.ink : COLORS.ink3)}
    </Pressable>
  );
}

function Arrows({ id, pager, page }: { id: string; pager: PagerStep; page: boolean }) {
  return (
    <View style={[styles.arrows, page ? styles.pageArrows : null]}>
      <Arrow
        label={page ? "Earlier pay month" : "Earlier month"}
        on={pager.canBack}
        onPress={() => pager.step(-1)}
        testID={`${id}-back`}
        page={page}
        glyph={(color) => <BackGlyph color={color} />}
      />
      <Arrow
        label={page ? "Later pay month" : "Later month"}
        on={pager.canNext}
        onPress={() => pager.step(1)}
        testID={`${id}-next`}
        page={page}
        glyph={(color) => <ChevronRightGlyph color={color} />}
      />
    </View>
  );
}

/** The pay month above a page of cards. */
function PageHeader({ node, scope, title, range }: BlockProps & { scope: BindScope; title: string; range: string }) {
  const { run, slug } = useTree();
  const pager = useContext(PagerStepContext);
  // A template's preview has no app behind it, and nothing there explains itself on tap.
  const info = slug ? (node.info as Action[] | undefined) : undefined;
  const [open] = useStateValue(info?.find((a) => a.do === "toggle")?.state);
  const pill = node.pill as Pill | undefined;
  return (
    <View style={styles.page}>
      {node.eyebrow ? <Text style={styles.eyebrow}>{plainText(String(node.eyebrow), scope)}</Text> : null}
      <View style={styles.pageRow}>
        <View style={styles.pageTitle}>
          <Text style={styles.pageName} numberOfLines={1} accessibilityRole="header" testID={`${node.id}-month`}>
            {title}
          </Text>
          {info ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${title}'s summary`}
              accessibilityState={{ expanded: !!open }}
              onPress={() => run(info, scope)}
              style={styles.info}
              testID={`${node.id}-info`}
            >
              <InfoGlyph color={COLORS.ink3} />
            </Pressable>
          ) : null}
        </View>
        {node.arrows && pager ? <Arrows id={node.id} pager={pager} page /> : null}
      </View>
      {pill ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${range.replace(" – ", " to ")}, change the start`}
          onPress={() => run(pill.tap, scope)}
          style={styles.dates}
          testID={`${node.id}-pill`}
        >
          <Text style={styles.datesWords} tabular>
            {plainText(pill.text, scope)}
          </Text>
          <ChevronDownGlyph color={COLORS.ink3} />
        </Pressable>
      ) : null}
    </View>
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
  if (node.size === "page") return <PageHeader node={node} scope={scope} title={title} range={range} />;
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
              accessibilityLabel={`${range.replace(" – ", " to ")}, change the start`}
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
      {node.arrows && pager ? <Arrows id={node.id} pager={pager} page={false} /> : null}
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
  arrows: { flexDirection: "row", gap: 6 },
  arrow: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.bg,
  },
  arrowOff: { backgroundColor: "transparent", opacity: 0.45 },
  // `.pm`.
  page: { alignItems: "flex-start" },
  eyebrow: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: SECONDARY_TEXT },
  pageRow: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 12 },
  pageTitle: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 2 },
  pageName: {
    flexShrink: 1,
    fontFamily: FONTS.semibold,
    fontSize: 26,
    lineHeight: 32,
    letterSpacing: -0.5,
    color: COLORS.ink,
  },
  info: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  pageArrows: { gap: 8 },
  pageArrow: { width: 32, height: 32, borderRadius: 16, backgroundColor: COLORS.surface },
  dates: { flexDirection: "row", alignItems: "center", gap: 4, height: 24, marginTop: 10 },
  datesWords: { fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22, color: COLORS.ink2 },
});
