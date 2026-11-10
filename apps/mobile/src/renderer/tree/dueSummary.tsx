// `dueSummary` and `dueSentence`: one sentence over the week (`poc.html` tdSummary, `.tdsum`), plain on the page. Each
// count is a soft button in its set's colour (overdue red, the others the app's) that shows its set in the week's fold,
// pressed while it shows, and brings the week's top to just under the bar; the same button again goes back to the day.
// The words and buttons wrap as one row, 8 pt apart across and down, so a button that wraps starts at the text's left
// edge. The numbers follow every tick: each read's count less the rows ticked since.
//
// Which sets it says is the shared rule (render/due-sentence.ts dueSaid). Revision 2's `dueSummary` says each set with
// any left: "You have 1 overdue item and 16 upcoming items", on the app page only. v69's `dueSentence` says what's
// overdue and the first of today's, tomorrow's and the rest of the week's with any left, ending in a full stop: "You
// have 1 overdue item and 4 due today."; with none of those, "You're all caught up this week." in green after it. It
// is on Home too, above the week, where a count opens the app page with its set shown (store.ts handOff).
//
// With nothing to say, centred: where to start ("Start by creating your first to-do" while the lists hold none at all,
// else "Nothing coming up"), "Speak into the app", and the speak button's wave in grey (`.tdempty`). Never on a
// template's phone.
import { useContext, useRef } from "react";
import { StyleSheet, View } from "react-native";

import { valueOf } from "@storelah/shared/blocks/bind";
import { dueSaid } from "@storelah/shared/render/due-sentence";
import { mixHex } from "@storelah/shared/theme/chart";

import { useAppBundle } from "@/lib/api/queries/apps";
import { useGlance, useGlanceOpen } from "@/renderer/glance";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, SECONDARY_TEXT, useLook } from "@/ui/tokens";

import { useBound, useTree, type BlockProps } from "./bind";
import { setLeft, setsIn, useForgetKept, useKept, useSetShown, type SetSpec } from "./sets";
import { WaveGlyph } from "./icons";
import { toneColor } from "./look";
import { TreeScrollContext } from "./scroll";
import { handOff, stateKey } from "./store";
import { Chip, SENTENCE_WORDS } from "./sentence";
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
  // Revision 2's summary is the app page's alone; v69's is on Home too. Neither is on a template's phone.
  if (!slug || (home && node.b !== "dueSentence")) return null;
  return <DueSummary node={node} home={home} />;
}

function DueSummary({ node, home }: BlockProps & { home: boolean }) {
  const scope = useBound(node);
  const { config, componentId, slug } = useTree();
  const look = useLook();
  const scroll = useContext(TreeScrollContext);
  const openApp = useGlanceOpen();
  const { data: bundle } = useAppBundle(slug);
  const [shown, setShown] = useSetShown(node.set);
  const [kept] = useKept(shown);
  const forget = useForgetKept();
  const height = useRef(0);
  const specs = setsIn(node);
  const sets = new Map(
    specs.map((set) => [
      set.key,
      { set, left: setLeft(set, scope, config.doneField, set.key === shown ? kept : undefined) },
    ]),
  );
  // What's still to do from today on, when the block reads it (`ahead`), else what its soon sets hold.
  const ahead = Array.isArray(node.ahead)
    ? (node.ahead as unknown[]).reduce<number>((n, ref) => {
        const v = valueOf(ref, scope);
        return n + (typeof v === "number" ? v : 0);
      }, 0)
    : undefined;
  const said = dueSaid(
    [...sets.values()].map(({ set, left }) => ({ key: set.key, left, soon: set.soon })),
    shown,
    ahead,
  );

  const pick = (set: SetSpec) => {
    // On Home, a count opens the app page with its set shown, the page's own copy of the state handed over.
    if (home) {
      if (!openApp || typeof node.set !== "string") return;
      handOff(slug, { [stateKey(config, componentId, node.set)]: set.key });
      openApp();
      return;
    }
    const next = shown === set.key ? null : set.key;
    forget();
    setShown(next);
    // The week's top to just under the bar: past this summary and the gap under it.
    if (next) scroll?.toCard(componentId, ABOVE + height.current + BELOW - (UNDER_BAR - CARD_UNDER_BAR));
  };

  if (said.empty) {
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

  const counted = said.said.flatMap((key) => sets.get(key) ?? []);
  const stop = typeof node.stop === "string" ? node.stop : "";
  const parts = counted.flatMap(({ set, left }, i) => {
    const on = shown === set.key;
    const ink = toneColor(set.tone, look);
    // Overdue's red, or the app's own colour for a tint (To-do's orange, under its deeper ink).
    const tint = set.tone === "accent" ? look.accent : ink;
    const none = set.none ?? String(node.none);
    const words = `${left || none} ${set.word}${set.noun === false ? "" : ` ${left === 1 ? String(node.item) : String(node.items)}`}`;
    // The last count keeps its full stop, so it never wraps alone (`.tdend`).
    const ended = (
      <Chip
        key={set.key}
        words={words}
        fill={mixHex(tint, COLORS.bg, on ? (set.tone === "accent" ? 0.26 : 0.24) : 0.12)}
        ink={ink}
        stop={stop && i === counted.length - 1 ? stop : undefined}
        hint={
          home
            ? `Opens them in ${bundle?.app.name ?? "the app"}`
            : on
              ? "Shows the day again"
              : "Shows them in the week"
        }
        selected={on}
        onPress={() => pick(set)}
        testID={`${node.id}-${set.key}`}
      />
    );
    return i === 0
      ? [ended]
      : [
          <Text key={`and-${set.key}`} style={styles.words}>
            {String(node.and)}
          </Text>,
          ended,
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
      {counted.length ? <Text style={styles.words}>{String(node.lead)}</Text> : null}
      {parts}
      {said.caughtUp && typeof node.caughtUp === "string" ? (
        <Text style={[styles.words, { color: toneColor("good", look) }]} testID={`${node.id}-caught-up`}>
          {node.caughtUp}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sentence: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    marginTop: ABOVE,
    marginBottom: BELOW,
  },
  words: { ...SENTENCE_WORDS, color: COLORS.ink },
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
