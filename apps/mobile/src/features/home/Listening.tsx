// Home while recording after a tap on one of its app pages (`poc.html` v70 micStart, mode "band"): the Entries head
// says "Listening" with a light sweeping through the word and the time so far, and the rows become the listening card:
// the words as they are said, the voice drawn as it is heard, and how to finish. The mic below has become the stop
// button (Dock.tsx). Home's apps page has no band: a recording there veils the page (Veil.tsx).
//
// The words: the phone has no live speech-to-text yet (the recording is sent when it stops and heard on the server; live
// words are a backend of their own, still to come), so the words line holds its placeholder, "Start talking", as the
// board's does before the first word (LiveWords).
import { Canvas, Glyphs, LinearGradient, Picture, Skia, createPicture } from "@shopify/react-native-skia";
import { useEffect, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type TextStyle } from "react-native";
import {
  Easing,
  cancelAnimation,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import type { VoiceMeter } from "@/features/capture/meter";
import { WAVE_BARS, waveBars } from "@/features/capture/meter";
import { clock } from "@/features/logs/MiniPlayer";
import { useTour } from "@/features/onboarding/store";
import { useDockStore } from "@/store/dock";
import { useDisplayPrefs } from "@/ui/display-prefs";
import { Text } from "@/ui/Text";
import { COLORS, FONTS, HOME, HOME_TEXT, ON_PAPER, RADII, SPACE, TEXT } from "@/ui/tokens";

import { SWEEP_STOPS, WORD_LINE, useSweep, useWordGlyphs, type WordRole } from "./shiny";

/** One pass of the light across the word. */
const SWEEP_MS = 2000;

/** What the words line says until there are words: the board's `.mic-live:empty` placeholder. */
export const LIVE_PLACEHOLDER = "Start talking";

/** "0:04": minutes and seconds since `startedAt`, as the player writes a length. */
export const elapsed = (startedAt: number, now: number): string => clock(Math.floor((now - startedAt) / 1000));

/** The time since the recording started, as the clock writes it, ticking four times a second. */
export function useElapsed(): string {
  const startedAt = useDockStore((s) => s.startedAt);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  return elapsed(startedAt, now);
}

/** The Entries head while recording: "Listening" and the time so far. */
export function ListeningHeader() {
  const time = useElapsed();
  return (
    <View style={styles.header} testID="home-listening">
      <ShinyWord text="Listening" base={HOME.shinyBase} light={HOME.shinyLight} style={styles.word} />
      <Text tabular tone="ink3" accessibilityLabel={`Recording for ${time}`} style={styles.timer}>
        {time}
      </Text>
    </View>
  );
}

/**
 * A word with a band of light sweeping through it, left to right, every SWEEP_MS (state: the dock is listening): from
 * `base` to `light` and back. Drawn in Skia so the light is clipped to the glyphs, on the title role or `role`. Under
 * Reduce Motion or Bold Text (the house Text steps the weight up), or until the face has loaded, plain `light` in
 * `style`.
 */
export function ShinyWord({
  text,
  base,
  light,
  role,
  style,
}: {
  text: string;
  base: string;
  light: string;
  role?: WordRole;
  style: TextStyle;
}) {
  const reduced = useReducedMotion();
  const { boldText } = useDisplayPrefs();
  const word = useWordGlyphs(text, role);
  const t = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    t.set(withRepeat(withTiming(1, { duration: SWEEP_MS, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(t);
  }, [reduced, t]);
  const { start, end } = useSweep(t, word?.width ?? 0, word?.height ?? 0);

  if (reduced || boldText || !word) {
    return (
      <Text accessibilityRole="header" style={[style, { color: light }]}>
        {text}
      </Text>
    );
  }
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={text}>
      <Canvas style={{ width: word.width, height: word.height }} pointerEvents="none">
        <Glyphs glyphs={word.glyphs} font={word.font}>
          <LinearGradient start={start} end={end} colors={[base, base, light, base, base]} positions={SWEEP_STOPS} />
        </Glyphs>
      </Canvas>
    </View>
  );
}

/**
 * The words as they are said, or LIVE_PLACEHOLDER until there are any (there are none yet: no live speech-to-text on
 * the phone). Read out as they change.
 */
export function LiveWords({
  words,
  style,
  placeholder,
}: {
  words?: string;
  style: StyleProp<TextStyle>;
  placeholder: string;
}) {
  // The first-open tour's mic plays its script here (round 93, features/onboarding): its words, until a backend's.
  const scripted = useTour((s) => s.words);
  const said = (words ?? scripted).trim();
  return (
    <Text
      accessibilityLiveRegion="polite"
      style={[style, said ? null : { color: placeholder }]}
      numberOfLines={3}
      testID="mic-live"
    >
      {said || LIVE_PLACEHOLDER}
    </Text>
  );
}

/** The listening card's waveform (`poc.html` .mic-wave): WAVE_BARS thin white bars, newest at the right, at one ink. */
const WAVE_HEIGHT = 48;
const BAR_WIDTH = 2;
const BAR_ALPHA = 0.92;
const BAR_MIN = 6.4;

/** The Today card's place while recording: the words as they are said, the voice as it is heard, and how to finish. */
export function ListenCard({ meter }: { meter: Pick<VoiceMeter, "levels" | "shift"> }) {
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const { levels, shift } = meter;
  // Bars BAR_WIDTH wide spread over the width: the gap is what is left between them.
  const gap = width > 0 ? (width - BAR_WIDTH * WAVE_BARS) / (WAVE_BARS - 1) : 0;
  const picture = useDerivedValue(() =>
    createPicture(
      (canvas) => {
        const paint = Skia.Paint();
        paint.setAntiAlias(true);
        paint.setColor(Skia.Color(HOME.shinyLight));
        paint.setAlphaf(BAR_ALPHA);
        for (const bar of waveBars(levels.get(), shift.get(), width, WAVE_HEIGHT, gap)) {
          const h = Math.max(BAR_MIN, bar.height);
          const r = bar.width / 2;
          canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(bar.x, (WAVE_HEIGHT - h) / 2, bar.width, h), r, r), paint);
        }
      },
      { width: Math.max(1, width), height: WAVE_HEIGHT },
    ),
  );
  return (
    <View style={styles.card} testID="home-listen-card">
      <LiveWords style={styles.live} placeholder={ON_PAPER.soft} />
      <View
        onLayout={onLayout}
        style={styles.wave}
        accessible
        accessibilityRole="image"
        accessibilityLabel="Microphone level"
        testID="dock-waveform"
      >
        {width > 0 ? (
          <Canvas style={{ width, height: WAVE_HEIGHT }} pointerEvents="none">
            <Picture picture={picture} />
          </Canvas>
        ) : null}
      </View>
      <Text tone="ink2" style={styles.line}>
        Tap the button to send
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACE.md,
    paddingTop: 12,
    paddingBottom: 10,
    // As tall as the head it stands in for, so nothing moves as recording starts.
    minHeight: Math.max(WORD_LINE, HOME_TEXT.entries.lineHeight),
  },
  word: TEXT.title,
  // On the word's baseline: the word's line is 30 pt, the timer's 22.
  timer: { paddingTop: 6 },
  // `poc.html` .mic-card: 18 16 16, 12 apart, at least 194 tall.
  card: {
    marginHorizontal: SPACE.md,
    minHeight: 194,
    gap: 12,
    paddingTop: 18,
    paddingHorizontal: SPACE.md,
    paddingBottom: SPACE.md,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    backgroundColor: COLORS.paperNew,
  },
  // `.mic-card .mic-live`: 22/28, in the paper's ink.
  live: { minHeight: 56, fontFamily: FONTS.regular, fontSize: 22, lineHeight: 28, letterSpacing: -0.2 },
  wave: { height: WAVE_HEIGHT },
  line: { textAlign: "center", fontSize: 17, lineHeight: 22 },
});
