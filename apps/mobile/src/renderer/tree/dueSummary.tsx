// `dueSummary` and `dueSentence`: one sentence over the week (`poc.html` tdSummary, `.tdsum`), plain on the page. Each
// count is a soft button in its set's colour (overdue red, the others the app's) that shows its set in the week's fold,
// pressed while it shows, and brings the week's top to just under the bar; the same button again goes back to the day.
// The words and buttons wrap as one row, 6 pt apart across and down, each button with "You have" or "and" before it as
// one unit (sentence.tsx Phrase), so a phrase that wraps starts at the text's left edge, in the sentence's type
// (sentence.tsx SENTENCE_WORDS: the design system's Heading, round 89). The numbers follow every tick: each read's
// count less the rows ticked since.
//
// Which sets it says is the shared rule (render/due-sentence.ts dueSaid). Revision 2's `dueSummary` says each set with
// any left: "You have 1 overdue item and 16 upcoming items", on the app page only. v69's `dueSentence` says what's
// overdue and the first of today's, tomorrow's and the rest of the week's with any left, ending in a full stop: "You
// have 1 overdue item and 4 due today."; with none of those, "You're all caught up this week." in green after it. It
// is on Home too, above the week, where a count opens the app page with its set shown (store.ts handOff).
//
// With nothing to say (revision 10, board round 75b): nothing at all while the lists hold no to-dos (the day under the
// week says it once, with its action), else one plain line, "Nothing coming up". Revision 2's centred "Start by
// creating your first to-do", "Speak into the app" and wave are gone. Never on a template's phone.
import { useContext, useRef } from "react";
import { StyleSheet, View } from "react-native";

import { valueOf } from "@storelah/shared/blocks/bind";
import { dueSaid } from "@storelah/shared/render/due-sentence";

import { useAppBundle } from "@/lib/api/queries/apps";
import { useGlance, useGlanceOpen } from "@/renderer/glance";
import { Text } from "@/ui/Text";
import { useShelfInk, useTheme, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { useBound, useTree, type BlockProps } from "./bind";
import { setLeft, setsIn, useForgetKept, useKept, useSetShown, type SetSpec } from "./sets";
import { useToneColor } from "./look";
import { TreeScrollContext } from "./scroll";
import { handOff, stateKey } from "./store";
import { Chip, Phrase, SENTENCE_PLAIN } from "./sentence";
import { useAnyRows } from "./todo";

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
  const tone = useToneColor();
  const lateInk = useShelfInk().lateInk;
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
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
  const any = useAnyRows(specs.flatMap((s) => s.lists.map((l) => l.rows)));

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
    // No to-dos at all: no summary. Some, none coming up: one plain line.
    if (!any) return null;
    return (
      <View style={styles.sentence} testID={`${node.id}-empty`}>
        <Text style={[styles.words, themed.ink]}>{String(node.clear)}</Text>
      </View>
    );
  }

  const counted = said.said.flatMap((key) => sets.get(key) ?? []);
  const stop = typeof node.stop === "string" ? node.stop : "";
  const parts = counted.map(({ set, left }, i) => {
    const on = shown === set.key;
    // "Overdue" in words is one red everywhere, the late ink (`--c-over-ink`, round 58), not the fills' red.
    const ink = set.tone === "over" ? lateInk : tone(set.tone);
    const none = set.none ?? String(node.none);
    const words = `${left || none} ${set.word}${set.noun === false ? "" : ` ${left === 1 ? String(node.item) : String(node.items)}`}`;
    // The last count keeps its full stop, so it never wraps alone (`.tdend`); each count wraps with the words before it,
    // "You have" or "and", as one (Phrase).
    return (
      <Phrase key={set.key} testID={`${node.id}-phrase`}>
        <Text style={[styles.words, styles.lead, themed.ink]}>{String(i === 0 ? node.lead : node.and)}</Text>
        <Chip
          words={words}
          fill={t.ink.surface}
          ink={ink}
          marked={on}
          stop={stop && i === counted.length - 1 ? stop : undefined}
          hint={
            home
              ? `Opens them in ${bundle?.app?.name ?? "the app"}`
              : on
                ? "Shows the day again"
                : "Shows them in the week"
          }
          selected={on}
          onPress={() => pick(set)}
          testID={`${node.id}-${set.key}`}
        />
      </Phrase>
    );
  });

  return (
    <View
      style={styles.sentence}
      onLayout={(e) => {
        height.current = e.nativeEvent.layout.height;
      }}
      testID={node.id}
    >
      {parts}
      {said.caughtUp && typeof node.caughtUp === "string" ? (
        <Text style={[styles.words, { color: tone("good") }]} testID={`${node.id}-caught-up`}>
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
    gap: 6,
    marginTop: ABOVE,
    marginBottom: BELOW,
  },
  // Board v93 (`#display p.tdsum`): the words Regular, the counts SemiBold on the soft grey, the picked one underlined.
  words: SENTENCE_PLAIN,
  // "You have" or "and" wraps within its phrase only when it can't share a line with its count.
  lead: { flexShrink: 1 },
});

// Colour only, one set per scheme (useThemedStyles): the sentence's words in the page's ink.
const makeThemed = (t: ThemeLook) => StyleSheet.create({ ink: { color: t.ink.ink } });
