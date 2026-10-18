// The session's transcript (web VoiceSession's overflow-y-auto pane): a short scrolling box inside the page that keeps
// the newest line in view as lines arrive. If the person scrolls up to reread, it stays where they are until they
// scroll back to the bottom.
import { memo, useCallback, useRef } from "react";
import { ScrollView, StyleSheet, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";

import type { TranscriptLine } from "@storelah/shared/voice/session";

import { FADE_IN } from "@/ui/motion";
import { Text } from "@/ui/Text";
import { COLORS, RADII, SPACE } from "@/ui/tokens";

/** How close to the bottom (pt) still counts as following the newest line. */
const FOLLOW_SLACK = 24;

export const Transcript = memo(function Transcript({ lines }: { lines: TranscriptLine[] }) {
  const reduced = useReducedMotion();
  const ref = useRef<ScrollView>(null);
  const following = useRef(true);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    following.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - FOLLOW_SLACK;
  }, []);

  const onContentSizeChange = useCallback(() => {
    if (following.current) ref.current?.scrollToEnd({ animated: !reduced });
  }, [reduced]);

  return (
    <ScrollView
      ref={ref}
      nestedScrollEnabled
      onScroll={onScroll}
      scrollEventThrottle={64}
      onContentSizeChange={onContentSizeChange}
      style={styles.box}
      contentContainerStyle={styles.content}
      accessibilityLabel="Transcript"
      testID="voice-transcript"
    >
      {lines.map((l) => (
        // A line still being heard is quieter (ink3, held to 4.5:1 like all text), not faded: a faded line fell to 3:1.
        <Animated.View key={l.id} entering={FADE_IN}>
          <Text variant="body" tone={!l.final ? "ink3" : l.who === "you" ? "ink" : "ink2"}>
            <Text variant="label" tone="ink3">
              {l.who === "you" ? "You  " : "Agent  "}
            </Text>
            {l.text}
          </Text>
        </Animated.View>
      ))}
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  box: { maxHeight: 240, flexGrow: 0, borderRadius: RADII.md, backgroundColor: COLORS.surface },
  content: { gap: SPACE.xs + 2, padding: SPACE.sm + 4 },
});
