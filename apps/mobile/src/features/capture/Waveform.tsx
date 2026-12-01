// The voice as it is heard, above the mic while recording behind the veil (`poc.html` v70 .mic-float): the words as
// they are said (their placeholder until there are any: the phone has no live speech-to-text yet), WAVE_BARS ink bars
// from the recorder's metering, newest at the right, scrolling a bar's width between readings, taller and darker when
// louder, and "Tap to send". The held mic's drawer draws the same bars (ListenDrawer.tsx).
//
// One Skia picture redrawn on the UI thread from the meter's shared values (meter.ts); React never re-renders for it.
import { Canvas, Picture, Skia, createPicture } from "@shopify/react-native-skia";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { useDerivedValue } from "react-native-reanimated";

import { LiveWords } from "@/features/home/Listening";
import { Text } from "@/ui/Text";
import { FONTS, SPACE, useTheme } from "@/ui/tokens";

import { waveBars, type VoiceMeter } from "./meter";

/** The waveform over the veil (`.mic-float .mic-wave`: 260 × 48). */
const FLOAT_WIDTH = 260;
const FLOAT_HEIGHT = 48;

/** The bars alone, `width` × `height`, in `color`. */
export function WaveBars({
  meter,
  width,
  height,
  color,
}: {
  meter: Pick<VoiceMeter, "levels" | "shift">;
  width: number;
  height: number;
  color: string;
}) {
  const { levels, shift } = meter;
  const picture = useDerivedValue(() =>
    createPicture(
      (canvas) => {
        const paint = Skia.Paint();
        paint.setAntiAlias(true);
        paint.setColor(Skia.Color(color));
        for (const bar of waveBars(levels.get(), shift.get(), width, height)) {
          paint.setAlphaf(bar.alpha);
          const radius = bar.width / 2;
          canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(bar.x, bar.y, bar.width, bar.height), radius, radius), paint);
        }
      },
      { width: Math.max(1, width), height },
    ),
  );
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Microphone level" testID="dock-waveform">
      <Canvas style={{ width: Math.max(1, width), height }} pointerEvents="none">
        <Picture picture={picture} />
      </Canvas>
    </View>
  );
}

export function Waveform({ meter }: { meter: Pick<VoiceMeter, "levels" | "shift"> }) {
  const { width: screen } = useWindowDimensions();
  // The board's 260 pt, narrower only on a phone that cannot fit it beside the dock's margins.
  const width = Math.min(FLOAT_WIDTH, screen - SPACE.md * 4);
  // The page's ink in its scheme (`.mic-float .mic-live`, `.mic-wave.ink i`: --ink; the placeholder --ink-3i).
  const { ink } = useTheme();
  return (
    <View style={styles.box} testID="dock-listening">
      <LiveWords style={[styles.live, { color: ink.ink }]} placeholder={ink.ink3} />
      <WaveBars meter={meter} width={width} height={FLOAT_HEIGHT} color={ink.ink} />
      <Text variant="body" tone="ink2" style={styles.tip}>
        Tap to send
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", gap: 12, paddingBottom: SPACE.sm },
  // `.mic-float .mic-live`: 22/28, centred, 28 in from the sides.
  live: {
    alignSelf: "stretch",
    minHeight: 56,
    paddingHorizontal: 28,
    textAlign: "center",
    fontFamily: FONTS.regular,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.2,
  },
  tip: { fontSize: 17, lineHeight: 22 },
});
