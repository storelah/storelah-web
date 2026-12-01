// `sentence`: words and soft buttons as one sentence, in To-do's summary type (`poc.html` v69 pmSum, `.tdsum`), then
// lines of their own under it: "This pay month [25 Oct – 24 Nov] you've spent [RM 806]" over "RM 118 over plan so
// far". The words and chips wrap as one row, 8 pt apart across and down, so a chip that wraps starts at the text's left
// edge; a chip's `stop` stays right after it. Board v93 (`#display p.tdsum`, round 63): the words are Regular, the chips
// and the lines under it SemiBold; every chip is on the soft grey (`--surface`), radius 10, a `plain` one's words in
// ink, an `accent` one's in the app's ink (Expenses' `--exp-ink`). On the app page a chip does its tap; on Home it opens
// the app page, as "Open ›" does. A template's phone leaves it out.
//
// Also the type the reasoning's sentences take (`lines` with `style: "sentence"`, `.why-lines`): SentenceWords runs its
// lines on as one paragraph, each bold run a chip of the app's colour.
import { type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { fillText, holds, plainText, type BindScope, type Segment } from "@storelah/shared/blocks/bind";
import { mixHex } from "@storelah/shared/theme/chart";

import { useGlance, useGlanceOpen } from "@/renderer/glance";
import { Text } from "@/ui/Text";
import { FONTS, useLookInk, useTheme, useThemedStyles, type LookInk, type ThemeLook } from "@/ui/tokens";

import { useBound, useTree, type BlockProps } from "./bind";
import { toneColor } from "./look";

type Part = {
  text: string;
  chip?: "plain" | "accent";
  label?: string;
  tap?: unknown;
  stop?: string;
  line?: boolean;
  tone?: string;
  if?: unknown;
};

/** The summary's type: 22/30 semibold (`.tdsum`), its chips' and lines' words. */
export const SENTENCE_WORDS = {
  fontFamily: FONTS.semibold,
  fontSize: 22,
  lineHeight: 30,
  letterSpacing: -0.3,
} as const;

/** The summary's own words between its chips, Regular (board v93 `#display p.tdsum`). */
export const SENTENCE_PLAIN = { ...SENTENCE_WORDS, fontFamily: FONTS.regular } as const;

/**
 * A summary chip's fill and words (board v93 `.tdsum .pmd`, `.pmv`): the soft grey, its words in ink or the app's ink,
 * in the scheme drawn.
 */
export function sumChip(chip: Part["chip"], look: LookInk, t: ThemeLook): { fill: string; ink: string } {
  return { fill: t.ink.surface, ink: chip === "accent" ? look.accentInk : t.ink.ink };
}

/**
 * A chip's fill and words: grey with the page's ink, or a 12% tint of the app's colour over the page with its ink
 * (`.why-lines b`: `--exp-ink` on `color-mix(--c-spent 12%, --bg)`).
 */
function chipLook(chip: Part["chip"], look: LookInk, t: ThemeLook): { fill: string; ink: string } {
  return chip === "accent"
    ? { fill: mixHex(look.accent, t.ink.bg, 0.12), ink: look.accentInk }
    : { fill: t.ink.surface2, ink: t.ink.ink };
}

/**
 * A soft button round its words, with what stays right after it (`poc.html` `.tdsum button`, `.tdend`): the pay month's
 * chips here, and To-do's counts (dueSummary), which also say what a tap does (`hint`) and whether theirs is shown.
 */
export function Chip({
  words,
  fill,
  ink,
  stop,
  label,
  hint,
  selected,
  marked = false,
  onPress,
  testID,
}: {
  words: string;
  fill: string;
  ink: string;
  stop?: string;
  label?: string;
  hint?: string;
  selected?: boolean;
  /** Underlined in its ink, 2 pt and 4 under the words (the picked count, `.tdsum .up[aria-pressed="true"]`). */
  marked?: boolean;
  onPress?: () => void;
  testID?: string;
}) {
  const themed = useThemedStyles(makeThemed);
  const box = (
    <View>
      <Text style={[styles.words, { color: ink }]} numberOfLines={1} tabular>
        {words}
      </Text>
      {marked ? (
        <View style={[styles.mark, { backgroundColor: ink }]} testID={testID ? `${testID}-mark` : undefined} />
      ) : null}
    </View>
  );
  const chip = onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? words}
      accessibilityHint={hint}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, { backgroundColor: fill }, pressed ? styles.pressed : null]}
      testID={testID}
    >
      {box}
    </Pressable>
  ) : (
    <View style={[styles.chip, { backgroundColor: fill }]} testID={testID}>
      {box}
    </View>
  );
  return stop ? (
    <View style={styles.ended}>
      {chip}
      <Text style={[styles.words, themed.ink]}>{stop}</Text>
    </View>
  ) : (
    chip
  );
}

export function SentenceBlock({ node }: BlockProps) {
  const { slug } = useTree();
  // A template's phone is a picture of Home's cards, without the sentence (`poc.html` homeCards' preview).
  return slug ? <Sentence node={node} /> : null;
}

function Sentence({ node }: BlockProps) {
  const scope = useBound(node);
  const { run } = useTree();
  const look = useLookInk();
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
  const home = useGlance();
  const openApp = useGlanceOpen();
  const parts = ((node.parts ?? []) as Part[]).filter((p) => p.if === undefined || holds(p.if, scope));
  const tap = (p: Part) => {
    if (home) openApp?.();
    else run(p.tap, scope);
  };
  return (
    <View style={[styles.sentence, home ? styles.home : null]} testID={node.id}>
      {parts.map((p, i) => {
        const words = plainText(p.text, scope);
        if (p.line)
          return (
            <Text
              key={i}
              style={[styles.words, styles.line, { color: toneColor(p.tone ?? "plain", look, t) }]}
              testID={`${node.id}-line`}
            >
              {words}
            </Text>
          );
        if (!p.chip)
          return (
            <Text key={i} style={[styles.plain, themed.ink]}>
              {`${words}${p.stop ?? ""}`}
            </Text>
          );
        const { fill, ink } = sumChip(p.chip, look, t);
        const tappable = Array.isArray(p.tap) && (!home || !!openApp);
        return (
          <Chip
            key={i}
            words={words}
            fill={fill}
            ink={ink}
            stop={p.stop}
            label={p.label ? plainText(p.label, scope) : undefined}
            onPress={tappable ? () => tap(p) : undefined}
            testID={`${node.id}-${p.chip}`}
          />
        );
      })}
    </View>
  );
}

/** A run of the paragraph: a word, or a bold run as a chip with what follows it with no space ("." or ","). */
type Piece = { word: string } | { chip: string; tail: string };

/** The paragraph's words and chips, from its lines' runs, the lines run on with a space between them. */
export function piecesOf(lines: readonly Segment[][]): Piece[] {
  const pieces: Piece[] = [];
  lines.forEach((runs) => {
    runs.forEach((run, k) => {
      if (run.bold) return void pieces.push({ chip: run.text, tail: "" });
      let text = run.text;
      const last = pieces[pieces.length - 1];
      // Punctuation right after a chip stays with it, so it never wraps alone.
      if (k > 0 && last && "chip" in last && !/^\s/.test(text)) {
        const tail = /^\S+/.exec(text)?.[0] ?? "";
        last.tail += tail;
        text = text.slice(tail.length);
      }
      for (const word of text.split(/\s+/)) if (word) pieces.push({ word });
    });
  });
  return pieces;
}

/** The reasoning's lines as one paragraph in the summary's type, its figures in chips of the app's colour. */
export function SentenceWords({
  lines,
  scope,
  testID,
}: {
  lines: readonly string[];
  scope: BindScope;
  testID?: string;
}) {
  const look = useLookInk();
  const t = useTheme();
  const themed = useThemedStyles(makeThemed);
  const { fill, ink } = chipLook("accent", look, t);
  const runs = lines.map((text) => fillText(text, scope));
  const said = runs.map((r) => r.map((s) => s.text).join("")).join(" ");
  const out: ReactNode[] = piecesOf(runs).map((p, i) =>
    "word" in p ? (
      <Text key={i} style={[styles.words, themed.ink]}>
        {p.word}
      </Text>
    ) : (
      <Chip key={i} words={p.chip} fill={fill} ink={ink} stop={p.tail || undefined} />
    ),
  );
  return (
    <View style={styles.paragraph} accessible accessibilityLabel={said} testID={testID}>
      {out}
    </View>
  );
}

const styles = StyleSheet.create({
  // `.tdsum`: 8 apart across and down, 4 above and below; Today 20 under its last line on the page, of which the page's
  // own gap between cards is 16 (Renderer BLOCKS_GAP).
  sentence: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 4, marginBottom: 4 },
  // On Home, Today 20 under it, of which Home's own gap between cards is 8 (`.hsum`).
  home: { marginBottom: 12 },
  words: SENTENCE_WORDS,
  plain: SENTENCE_PLAIN,
  // A line of its own under the sentence (`.pmst`, flex-basis 100%).
  line: { width: "100%" },
  chip: { height: 30, paddingHorizontal: 9, borderRadius: 10, borderCurve: "continuous", justifyContent: "center" },
  // 2 pt, 4 under the baseline of 22/30 words (`text-underline-offset: 4px`); React Native can't set either on a Text.
  mark: { position: "absolute", left: 0, right: 0, top: 25, height: 2, borderRadius: 1 },
  pressed: { opacity: 0.7 },
  ended: { flexDirection: "row", alignItems: "center" },
  // `.why-lines`: a word's space apart, chips 30 high on 38 pt lines, so lines after keep 8 apart.
  paragraph: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 6,
    rowGap: 8,
    paddingBottom: 6,
  },
});

// Colour only, one set per scheme (useThemedStyles): the sentence's words in the page's ink.
const makeThemed = (t: ThemeLook) => StyleSheet.create({ ink: { color: t.ink.ink } });
