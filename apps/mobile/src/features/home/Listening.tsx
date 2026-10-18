// Home while recording (the capture dock's "recording" phase): the switcher's row says "Listening" with a light
// sweeping through the word and the time so far, and the Today card becomes the listening card, the voice drawn as it
// is heard. The orb below has become the stop button (Dock.tsx). No words are shown as they are said: the phone sends
// the recording when it stops, and speech-to-text runs on the server, so the card's line says how to finish instead.
import { Canvas, Glyphs, LinearGradient, Picture, Skia, createPicture, useFont, vec } from "@shopify/react-native-skia";
import { useEffect, useState } from "react";
import { PixelRatio, StyleSheet, View, type LayoutChangeEvent } from "react-native";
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
import { useDockStore } from "@/store/dock";
import { useDisplayPrefs } from "@/ui/display-prefs";
import { Text } from "@/ui/Text";
import { FONTS, HOME, RADII, SPACE } from "@/ui/tokens";

const GEIST_SEMIBOLD = require("../../../assets/fonts/Geist-SemiBold.ttf");

/** The word's size, as the switcher's names (30 pt, scaled with Dynamic Type up to twice). */
const WORD_SIZE = 30;
const WORD_LINE = 36;
/** The names' tracking (-0.6 at 30 pt), applied glyph by glyph in Skia. */
const WORD_TRACKING = -0.6;
/** One pass of the light across the word. */
const SWEEP_MS = 2000;

/** "0:04": minutes and seconds since `startedAt`, as the player writes a length. */
export const elapsed = (startedAt: number, now: number): string => clock(Math.floor((now - startedAt) / 1000));

/** The switcher's row while recording: "Listening" and the time so far. */
export function ListeningHeader() {
  const startedAt = useDockStore((s) => s.startedAt);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const time = elapsed(startedAt, now);
  return (
    <View style={styles.header} testID="home-listening">
      <ShinyWord text="Listening" />
      <Text tabular tone="ink3" accessibilityLabel={`Recording for ${time}`} style={styles.timer}>
        {time}
      </Text>
    </View>
  );
}

/**
 * A word with a band of light sweeping through it, left to right, every SWEEP_MS (state: the dock is listening).
 * Drawn in Skia so the light is clipped to the glyphs. Under Reduce Motion or Bold Text (the house Text steps the
 * weight up), or until the face has loaded, plain white.
 */
function ShinyWord({ text }: { text: string }) {
  const reduced = useReducedMotion();
  const { boldText } = useDisplayPrefs();
  const scale = Math.min(2, PixelRatio.getFontScale());
  const font = useFont(GEIST_SEMIBOLD, WORD_SIZE * scale);
  const t = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    t.set(withRepeat(withTiming(1, { duration: SWEEP_MS, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(t);
  }, [reduced, t]);

  // Glyph by glyph, so the word keeps the names' tracking.
  const ids = font ? font.getGlyphIDs(text) : [];
  const advances = font ? font.getGlyphWidths(ids) : [];
  const tracking = WORD_TRACKING * scale;
  const starts = advances.reduce<number[]>((acc, w, i) => [...acc, (acc[i] ?? 0) + w + tracking], [0]);
  const glyphs = ids.map((id, i) => ({ id, pos: vec(starts[i], 0) }));
  const width = Math.max(0, (starts[ids.length] ?? 0) - tracking) + 2;
  const height = WORD_LINE * scale;
  // A gradient twice the word's width slides from -1.5 to +0.5 widths, so its bright middle crosses the word.
  const start = useDerivedValue(() => vec(width * (-1.5 + 2 * t.get()), 0));
  const end = useDerivedValue(() => vec(width * (0.5 + 2 * t.get()), height * 0.6));

  if (reduced || boldText || !font) {
    return (
      <Text accessibilityRole="header" style={styles.word}>
        {text}
      </Text>
    );
  }
  const { ascent, descent } = font.getMetrics();
  const baseline = (height - (descent - ascent)) / 2 - ascent;
  const placed = glyphs.map((g) => ({ id: g.id, pos: vec(g.pos.x, baseline) }));
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={text}>
      <Canvas style={{ width, height }} pointerEvents="none">
        <Glyphs glyphs={placed} font={font}>
          <LinearGradient
            start={start}
            end={end}
            colors={[HOME.shinyBase, HOME.shinyBase, HOME.shinyLight, HOME.shinyBase, HOME.shinyBase]}
            positions={[0, 0.35, 0.5, 0.65, 1]}
          />
        </Glyphs>
      </Canvas>
    </View>
  );
}

/** The listening card's waveform: WAVE_BARS thin white bars, newest at the right, at one ink; silence is a low row of bars. */
const WAVE_HEIGHT = 64;
const BAR_WIDTH = 2;
const BAR_ALPHA = 0.92;
const BAR_MIN = 6.4;

/** The Today card's place while recording: the voice as it is heard, and how to finish. */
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
    minHeight: WORD_LINE,
  },
  word: {
    fontFamily: FONTS.semibold,
    fontSize: WORD_SIZE,
    lineHeight: WORD_LINE,
    letterSpacing: -0.6,
    color: HOME.shinyLight,
  },
  // On the word's baseline: the word's line is 36 pt, the timer's 22.
  timer: { paddingTop: 10 },
  card: {
    marginHorizontal: SPACE.md,
    minHeight: 194,
    paddingTop: SPACE.xl + SPACE.md,
    paddingHorizontal: SPACE.md,
    paddingBottom: SPACE.md,
    borderRadius: RADII.lg,
    borderCurve: "continuous",
    backgroundColor: HOME.card,
  },
  wave: { height: WAVE_HEIGHT },
  line: { marginTop: SPACE.sm + SPACE.xs, textAlign: "center" },
});
