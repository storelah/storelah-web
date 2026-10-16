// The voice as it is heard, above the orb while recording (web CaptureDock `Waveform`): WAVE_BARS ink bars from the
// recorder's metering, newest at the right, scrolling a bar's width between readings. Taller and darker when louder.
// No words are shown here: the only transcript that counts is the one speech-to-text returns once it is sent.
//
// One Skia picture redrawn on the UI thread from the meter's shared values (meter.ts); React never re-renders for it.
import { Canvas, Picture, Skia, createPicture } from "@shopify/react-native-skia";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import { useDerivedValue } from "react-native-reanimated";

import { Text } from "@/ui/Text";
import { COLORS, SPACE } from "@/ui/tokens";

import { WAVE_HEIGHT, WAVE_WIDTH, waveBars, type VoiceMeter } from "./meter";

export function Waveform({ meter }: { meter: Pick<VoiceMeter, "levels" | "shift"> }) {
  const { width: screen } = useWindowDimensions();
  // The web's 320 pt, narrower only on a phone that cannot fit it beside the dock's margins.
  const width = Math.min(WAVE_WIDTH, screen - SPACE.md * 4);
  const height = WAVE_HEIGHT;
  const { levels, shift } = meter;

  const picture = useDerivedValue(() =>
    createPicture(
      (canvas) => {
        const paint = Skia.Paint();
        paint.setAntiAlias(true);
        paint.setColor(Skia.Color(COLORS.ink));
        for (const bar of waveBars(levels.get(), shift.get(), width, height)) {
          paint.setAlphaf(bar.alpha);
          const radius = bar.width / 2;
          canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(bar.x, bar.y, bar.width, bar.height), radius, radius), paint);
        }
      },
      { width, height },
    ),
  );

  return (
    <View style={styles.box} testID="dock-waveform">
      <View accessible accessibilityRole="image" accessibilityLabel="Microphone level">
        <Canvas style={{ width, height }} pointerEvents="none">
          <Picture picture={picture} />
        </Canvas>
      </View>
      <Text variant="body" tone="ink2">
        Tap to send
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", gap: SPACE.md, paddingBottom: SPACE.sm },
});
