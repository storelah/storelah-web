// `sentence`: words and soft buttons as one sentence, in To-do's summary type (`poc.html` v69 pmSum, `.tdsum`), then
// lines of their own under it: "This pay month [25 Oct – 24 Nov] you've spent [RM 806]" over "RM 108 over plan so
// far". The words and chips wrap as one row, 6 pt apart across and down, each chip with the words before it as one unit
// (Phrase: "you've spent [RM 806]" falls to the next line together, as on the board), so a phrase that wraps starts at
// the text's left edge; a chip's `stop` stays right after it. Board v93 (`#display p.tdsum`, round 63): the words are Regular, the chips
// and the lines under it SemiBold; every chip is on the soft grey (`--surface`), a `plain` one's words in ink, an
// `accent` one's in the app's ink (Expenses' `--exp-ink`). Board v114 (round 89, founder: "way too large and bolded"):
// the design system's Heading, 17/24, chips 26 tall, 7 at the sides, corners 8. On the app page a chip does its tap; on
// Home it opens the app page, as "Open ›" does. A template's phone leaves it out.
//
// Also the reasoning's sentences (`lines` with `style: "sentence"`, `.why-lines`): SentenceWords runs its lines on as
// one paragraph in their own type (round 51: 18/30 Bold), each bold run a chip of the app's colour, the same chip.
import { type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { fillText, holds, plainText, type BindScope, type Segment } from "@storelah/shared/blocks/bind";
import { mixHex } from "@storelah/shared/theme/chart";

import { useGlance, useGlanceOpen } from "@/renderer/glance";
import { Text } from "@/ui/Text";
import { FONTS, useLookInk, useTheme, useThemedStyles, type LookInk, type ThemeLook } from "@/ui/tokens";
import { underlineTop } from "@/ui/Underline";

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

/** The summary's type (`.tdsum`, round 89): the design system's Heading, 17/24 semibold, its chips' and lines' words. */
export const SENTENCE_WORDS = {
  fontFamily: FONTS.semibold,
  fontSize: 17,
  lineHeight: 24,
  letterSpacing: -0.1,
} as const;

/** The summary's own words between its chips, Regular (board v93 `#display p.tdsum`). */
export const SENTENCE_PLAIN = { ...SENTENCE_WORDS, fontFamily: FONTS.regular } as const;

/** The reasoning's type, its words and chips alike (`.why-lines`, round 51: "smaller and bolder"): 18/30 Bold. */
const WHY_WORDS = {
  fontFamily: FONTS.bold,
  fontSize: 18,
  lineHeight: 30,
  letterSpacing: -0.2,
} as const;

/** A picked count's underline: 2 pt, its top 4 under the words' baseline (`text-underline-offset: 4px`). */
const MARK_OFFSET = 4;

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
  font = SENTENCE_WORDS,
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
  /** Its words' type, and its stop's: the summary's, or the reasoning's (WHY_WORDS). */
  font?: typeof SENTENCE_WORDS | typeof WHY_WORDS;
  onPress?: () => void;
  testID?: string;
}) {
  const themed = useThemedStyles(makeThemed);
  const box = (
    <View>
      <Text style={[font, { color: ink }]} numberOfLines={1} tabular>
        {words}
      </Text>
      {marked ? (
        <View
          style={[
            styles.mark,
            { top: underlineTop(font.fontSize, font.lineHeight, MARK_OFFSET), backgroundColor: ink },
          ]}
          testID={testID ? `${testID}-mark` : undefined}
        />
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
      <Text style={[font, themed.ink]}>{stop}</Text>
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
  const drawn = parts.map((p, i) => {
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
        <Text key={i} style={[styles.plain, styles.lead, themed.ink]}>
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
  });
  // Words right before a chip wrap with it as one ("you've spent [RM 806]"), as the board's lines fall.
  const out: ReactNode[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i].chip && !parts[i].line && parts[i + 1]?.chip) {
      out.push(
        <Phrase key={i} testID={`${node.id}-phrase`}>
          {drawn[i]}
          {drawn[i + 1]}
        </Phrase>,
      );
      i++;
    } else out.push(drawn[i]);
  }
  return (
    <View style={[styles.sentence, home ? styles.home : null]} testID={node.id}>
      {out}
    </View>
  );
}

/**
 * Words and the chip after them, wrapping as one unit (board v114: "you've spent [RM 806]" and "and [4 due today]" fall
 * to the next line together, never the chip alone): the pay month's and To-do's summary (dueSummary).
 */
export function Phrase({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View style={styles.phrase} testID={testID}>
      {children}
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

/** The reasoning's lines as one paragraph in their type (WHY_WORDS), its figures in chips of the app's colour. */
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
      <Text key={i} style={[styles.why, themed.ink]}>
        {p.word}
      </Text>
    ) : (
      <Chip
        key={i}
        words={p.chip}
        fill={fill}
        ink={ink}
        stop={p.tail || undefined}
        font={WHY_WORDS}
        testID={testID ? `${testID}-chip` : undefined}
      />
    ),
  );
  return (
    <View style={styles.paragraph} accessible accessibilityLabel={said} testID={testID}>
      {out}
    </View>
  );
}

const styles = StyleSheet.create({
  // `.tdsum`: 6 apart across and down (round 89), 4 above and below; Today 20 under its last line on the page, of which
  // the page's own gap between cards is 16 (Renderer BLOCKS_GAP).
  sentence: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 4, marginBottom: 4 },
  // On Home, Today 20 under it, of which Home's own gap between cards is 8 (`.hsum`).
  home: { marginBottom: 12 },
  words: SENTENCE_WORDS,
  plain: SENTENCE_PLAIN,
  why: WHY_WORDS,
  // A phrase and its chip on one line, 6 apart; its words wrap within it only when the two can't fit a line together.
  phrase: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "100%" },
  lead: { flexShrink: 1 },
  // A line of its own under the sentence (`.pmst`, flex-basis 100%).
  line: { width: "100%" },
  // `.tdsum button` (round 89) and `.why-lines b` (round 51): 26 tall, 7 at the sides, corners 8.
  chip: { height: 26, paddingHorizontal: 7, borderRadius: 8, borderCurve: "continuous", justifyContent: "center" },
  // 2 pt (`text-decoration-thickness`), its top placed from the words' baseline (Chip); React Native can't set either.
  mark: { position: "absolute", left: 0, right: 0, height: 2, borderRadius: 1 },
  pressed: { opacity: 0.7 },
  ended: { flexDirection: "row", alignItems: "center" },
  // `.why-lines` (round 51): a word's space apart (4 at 18 pt Bold), chips 26 high on 30 pt lines, so lines follow on.
  paragraph: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 4,
    paddingBottom: 6,
  },
});

// Colour only, one set per scheme (useThemedStyles): the sentence's words in the page's ink.
const makeThemed = (t: ThemeLook) => StyleSheet.create({ ink: { color: t.ink.ink } });
