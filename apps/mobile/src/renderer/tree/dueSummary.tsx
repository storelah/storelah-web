// `dueSummary`: one sentence over the week on the app page (`poc.html` tdSummary, `.tdsum`), plain on the page: "You have
// 1 overdue item and 16 upcoming items". Each count is a soft button in its set's colour (overdue red, upcoming the app's)
// that shows its set in the week's fold, pressed while it shows, and brings the week's top to just under the bar; the
// same button again goes back to the day. A set with none left is left out unless it is the one shown ("no overdue
// items"). The words and buttons wrap as one row, 8 pt apart across and down, so a button that wraps starts at the
// text's left edge. The numbers follow every tick: each read's count less the rows ticked since.
//
// With none left in any set, centred: where to start ("Start by creating your first to-do" while the lists hold none at
// all, else "Nothing coming up"), "Speak into the app", and the speak button's wave in grey (`.tdempty`). Drawn on the
// app page only: never on Home, nor on a template's phone.
import { useContext, useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { mixHex } from "@storelah/shared/theme/chart";

import { useAppBundle } from "@/lib/api/queries/apps";
import { useGlance } from "@/renderer/glance";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT, useLook } from "@/ui/tokens";

import { useBound, useTree, type BlockProps } from "./bind";
import { setLeft, setsIn, useForgetKept, useKept, useSetShown, type SetSpec } from "./sets";
import { WaveGlyph } from "./icons";
import { toneColor } from "./look";
import { TreeScrollContext } from "./scroll";
import { readName } from "./todo";

/** The summary's own space: 4 above and below it, and the week card 20 under it (`.tdsum`, `.abody`'s gap). */
const ABOVE = 4;
const BELOW = 20;
/** The week's top under the bar once a count is tapped: 12 under it, where a card scrolled to sits 8 (scroll-anchor.ts). */
const UNDER_BAR = 12;
const CARD_UNDER_BAR = 8;

export function DueSummaryBlock({ node }: BlockProps) {
  const home = useGlance();
  const { slug } = useTree();
  if (home || !slug) return null;
  return <DueSummary node={node} />;
}

function DueSummary({ node }: BlockProps) {
  const scope = useBound(node);
  const { config, componentId, slug } = useTree();
  const look = useLook();
  const scroll = useContext(TreeScrollContext);
  const { data: bundle } = useAppBundle(slug);
  const [shown, setShown] = useSetShown(node.set);
  const [kept] = useKept(shown);
  const forget = useForgetKept();
  const height = useRef(0);
  const sets = setsIn(node).map((set) => ({
    set,
    left: setLeft(set, scope, config.doneField, set.key === shown ? kept : undefined),
  }));
  const counted = sets.filter(({ set, left }) => left > 0 || set.key === shown);

  const pick = (set: SetSpec) => {
    const next = shown === set.key ? null : set.key;
    forget();
    setShown(next);
    // The week's top to just under the bar: past this summary and the gap under it.
    if (next) scroll?.toCard(componentId, ABOVE + height.current + BELOW - (UNDER_BAR - CARD_UNDER_BAR));
  };

  if (counted.length === 0) {
    // Whether the lists hold any to-do at all, done or undated: what Data counts.
    const reads = (config.reads ?? {}) as Record<string, { table?: string }>;
    const tables = new Set(
      setsIn(node).flatMap((s) => s.lists.map((l) => reads[readName(l.rows)]?.table ?? config.collection)),
    );
    const any = (bundle?.collections ?? []).some((c) => tables.has(c.key) && (c.recordCount ?? 0) > 0);
    return (
      <View style={styles.empty} testID={`${node.id}-empty`}>
        <Text style={styles.emptyLine} accessibilityRole="header">
          {any ? String(node.clear) : String(node.empty)}
        </Text>
        <Text style={styles.hint}>{String(node.hint)}</Text>
        <View style={styles.wave} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <WaveGlyph color={COLORS.ink3} />
        </View>
      </View>
    );
  }

  const parts = counted.flatMap(({ set, left }, i) => {
    const on = shown === set.key;
    const ink = toneColor(set.tone, look);
    // Overdue's red, or the app's own colour for a tint (To-do's orange, under its deeper ink).
    const tint = set.tone === "accent" ? look.accent : ink;
    const words = `${left || String(node.none)} ${set.word} ${left === 1 ? String(node.item) : String(node.items)}`;
    const button = (
      <Pressable
        key={set.key}
        accessibilityRole="button"
        accessibilityLabel={words}
        accessibilityHint={on ? "Shows the day again" : `Shows them in the week`}
        accessibilityState={{ selected: on }}
        onPress={() => pick(set)}
        style={({ pressed }) => [
          styles.count,
          { backgroundColor: mixHex(tint, COLORS.bg, on ? (set.tone === "accent" ? 0.26 : 0.24) : 0.12) },
          pressed ? styles.pressed : null,
        ]}
        testID={`${node.id}-${set.key}`}
      >
        <Text style={[styles.words, { color: ink }]} numberOfLines={1}>
          {words}
        </Text>
      </Pressable>
    );
    return i === 0
      ? [button]
      : [
          <Text key={`and-${set.key}`} style={styles.words}>
            {String(node.and)}
          </Text>,
          button,
        ];
  });

  return (
    <View
      style={styles.sentence}
      onLayout={(e) => {
        height.current = e.nativeEvent.layout.height;
      }}
      testID={node.id}
    >
      <Text style={styles.words}>{String(node.lead)}</Text>
      {parts}
    </View>
  );
}

const WORDS = { fontFamily: FONTS.semibold, fontSize: 22, lineHeight: 30, letterSpacing: -0.3 } as const;

const styles = StyleSheet.create({
  sentence: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    marginTop: ABOVE,
    marginBottom: BELOW,
  },
  words: { ...WORDS, color: COLORS.ink },
  count: { height: 30, paddingHorizontal: 9, borderRadius: 9, borderCurve: "continuous", justifyContent: "center" },
  pressed: { opacity: 0.7 },
  // `.tdempty`: 8 above, 16 at the sides, 4 under, centred; then the week 20 under it.
  empty: { alignItems: "center", paddingTop: 8, paddingHorizontal: 16, paddingBottom: 4, marginBottom: BELOW - 4 },
  emptyLine: { fontFamily: FONTS.semibold, fontSize: 20, lineHeight: 26, color: COLORS.ink, textAlign: "center" },
  hint: {
    marginTop: 4,
    fontFamily: FONTS.regular,
    fontSize: 16,
    lineHeight: 22,
    color: SECONDARY_TEXT,
    textAlign: "center",
  },
  wave: { marginTop: 12 },
});
