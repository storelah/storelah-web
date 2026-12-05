// The capture card's progress (board v92 .mic-job: .cj-pct, .cj-svg, .cj-labels; rounds 68 and 69), drawn from
// progress.ts: a blue percentage counting up (600 17/22, tabular), a 10 pt bar riding a gentle wave over a light track, a
// checkpoint per stage that fills blue and pops as the bar reaches it, showing its own stage's mark in white (Phosphor
// Regular shapes, 1.25 at a 12 pt box: Sending an arrow up, Understanding three dots, the last one a tick), a white head
// with a soft pulsing halo at the bar's end, and under each checkpoint its word, 13/18: brand blue 600 while it works
// ("Sending", "Understanding", "Saving"), ink 500 once done ("Sent", "Understood", "Saved"), the later ones grey; the
// last one at the right. Saved, the bar runs to the end and it all turns green.
//
// The bar moves every frame on the UI thread (a frame callback reading the clock against the card's pace; Skia draws
// from shared values), so React renders only when a stage changes and when the percentage's figure does. Under Reduce
// Motion the halo does not pulse and the checkpoints do not pop; the bar still advances.
//
// No sticker leads the title row any more (round 68: "No Fluent stickers"): the checkpoints carry the stages' marks.
import { Canvas, Circle, Group, LinearGradient, Path, Skia, vec } from "@shopify/react-native-skia";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import {
  Easing,
  cancelAnimation,
  useAnimatedReaction,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { CARD_STAGES, cardStage } from "@storelah/shared/capture/capture-stage";

import { EASE_IN_OUT } from "@/ui/motion";
import { Text } from "@/ui/Text";
import { CAPTURE_CARD, FONTS } from "@/ui/tokens";

import {
  STAGES,
  WAVE_BOX,
  checkpoints,
  pointAlong,
  progressAt,
  reachedAt,
  waveLengths,
  wavePath,
  wavePoints,
  paceOf,
  type Pace,
} from "./progress";

type CardLook = (typeof CAPTURE_CARD)["light"];
/** What the bar is paced from: the card's key, what it is and the step it is on. */
type PacedCard = Parameters<typeof paceOf>[0];

/** The bar's stroke, a checkpoint's radius and ring, the head's radius and ring, and the halo's (`.cj-*`). */
const STROKE = 10;
const NODE_R = 8;
const NODE_RING = 3;
const HEAD_R = 6;
const HEAD_RING = 3;
const HALO_R = 11;
/** The halo breathes: 1.6 × and fading from 0.2 to 0.05 at its widest, over 1.1 s. */
const HALO_GROW = 0.6;
const HALO_MS = 550;
/** A checkpoint reached pops: 0.6 → 1.35 → 1 over 320 ms. */
const POP_FROM = 0.6;
const POP_PEAK = 1.35;
const POP_UP_MS = 176;
const POP_DOWN_MS = 144;
const POP_EASE = Easing.bezier(0.2, 0.8, 0.2, 1);
/** A label's box, centred on its checkpoint. */
const LABEL_BOX = 120;
/**
 * How far the drawing reaches past the bar's box on every side (`.cj-svg { overflow: visible }`): the last checkpoint
 * sits 5 in from the right with its 8 radius and ring, and the head's halo breathes out to 18, so they draw into the
 * card's 16 padding instead of being cut at the bar's edge.
 */
const BLEED = 16;

/**
 * A checkpoint's mark once reached (round 68, `CJ_MARK`): its stage's own shape from Phosphor Regular on a 24 grid,
 * drawn in white in a 12 pt box (half size) with a 1.25 pt line; three dots are filled. The last checkpoint, reached
 * when it is saved, is the tick.
 */
export const CHECKPOINT_MARKS = {
  sending: { lines: "M12 20.25V3.75M5.25 10.5 12 3.75l6.75 6.75", dots: [] },
  understanding: {
    lines: null,
    dots: [
      [5.625, 12],
      [12, 12],
      [18.375, 12],
    ],
  },
  saving: { lines: "M12 3.75v16.5M5.25 13.5 12 20.25l6.75-6.75", dots: [] },
  saved: { lines: "M3.75 13.5 9 18.75 21 6.75", dots: [] },
} as const satisfies Record<string, { lines: string | null; dots: readonly (readonly [number, number])[] }>;
export type CheckpointMark = keyof typeof CHECKPOINT_MARKS;
/** The mark's box, its line, and a dot's radius on the 24 grid. */
export const MARK_BOX = 12;
export const MARK_LINE = 1.25;
const MARK_DOT = 2;

/** Which mark checkpoint `index` shows: its stage's, the last one the tick. */
export function checkpointMark(index: number): CheckpointMark {
  if (index >= STAGES - 1) return "saved";
  return (["sending", "understanding", "saving"] as const)[Math.max(0, index)];
}

/**
 * The bar's place (0..1) for `card`, moved every frame against the clock from its pace (kept by its key: a card drawn
 * again starts where it was) while `active`. The pace moves on as the card's stage does, before the frame is painted.
 */
export function usePacedProgress(card: PacedCard, reduced: boolean, active: boolean): SharedValue<number> {
  const progress = useSharedValue(0);
  const live = useSharedValue<Pace | null>(null);
  const stage = cardStage(card);
  const latest = useRef(card);
  useLayoutEffect(() => {
    latest.current = card;
  });
  useLayoutEffect(() => {
    const now = Date.now();
    const pace = paceOf(latest.current, now);
    live.set(pace);
    progress.set(progressAt(pace, now, reduced));
  }, [card.key, stage, reduced, live, progress]);
  const frame = useFrameCallback(() => {
    "worklet";
    const pace = live.get();
    if (!pace) return;
    const p = progressAt(pace, Date.now(), reduced);
    if (p !== progress.get()) progress.set(p);
  }, false);
  useEffect(() => {
    frame.setActive(active);
    return () => frame.setActive(false);
  }, [frame, active]);
  return progress;
}

/** The percentage, counting up with the bar (re-rendered only when its figure changes). */
export function Percent({ progress, look, done }: { progress: SharedValue<number>; look: CardLook; done: boolean }) {
  // Read on the UI thread, never during render: the first reaction sets it as the card draws.
  const [shown, setShown] = useState(0);
  useAnimatedReaction(
    () => Math.round(progress.get() * 100),
    (now, was) => {
      if (now !== was) scheduleOnRN(setShown, now);
    },
  );
  const figure = done ? 100 : shown;
  return (
    <Text tabular style={[styles.pct, { color: done ? look.okInk : look.a }]} testID="capture-card-pct">
      {`${figure}%`}
    </Text>
  );
}

/** One checkpoint: a ring on the track, filled with its stage's white mark once the bar reaches it, popping as it does. */
function Checkpoint({
  at,
  index,
  progress,
  look,
  done,
  reduced,
}: {
  at: { x: number; y: number };
  index: number;
  progress: SharedValue<number>;
  look: CardLook;
  done: boolean;
  reduced: boolean;
}) {
  const on = useDerivedValue(() => (reachedAt(progress.get()) > index ? 1 : 0));
  const pop = useSharedValue(1);
  useAnimatedReaction(
    () => on.get(),
    (now, was) => {
      if (reduced || was === null || now !== 1 || was !== 0) return;
      pop.set(
        withSequence(
          withTiming(POP_FROM, { duration: 0 }),
          withTiming(POP_PEAK, { duration: POP_UP_MS, easing: POP_EASE }),
          withTiming(1, { duration: POP_DOWN_MS, easing: POP_EASE }),
        ),
      );
    },
  );
  const transform = useDerivedValue(() => [{ scale: pop.get() }]);
  const reached = done ? look.ok : look.a;
  const fill = useDerivedValue(() => (on.get() ? reached : look.bg));
  const ring = useDerivedValue(() => (on.get() ? reached : look.track));
  const mark = CHECKPOINT_MARKS[checkpointMark(index)];
  const lines = useMemo(() => (mark.lines ? Skia.Path.MakeFromSVGString(mark.lines) : null), [mark.lines]);
  // The 24 grid drawn at half size, centred on the checkpoint (`translate(x - 6, y - 6) scale(.5)`).
  const scale = MARK_BOX / 24;
  const place = useMemo(
    () => [{ translateX: at.x - MARK_BOX / 2 }, { translateY: at.y - MARK_BOX / 2 }, { scale }],
    [at.x, at.y, scale],
  );
  return (
    <Group origin={vec(at.x, at.y)} transform={transform}>
      <Circle cx={at.x} cy={at.y} r={NODE_R} color={fill} />
      <Circle cx={at.x} cy={at.y} r={NODE_R} style="stroke" strokeWidth={NODE_RING} color={ring} />
      <Group transform={place} opacity={on}>
        {lines ? (
          <Path
            path={lines}
            style="stroke"
            strokeWidth={MARK_LINE / scale}
            strokeCap="round"
            strokeJoin="round"
            color={look.tick}
          />
        ) : null}
        {mark.dots.map(([cx, cy]) => (
          <Circle key={cx} cx={cx} cy={cy} r={MARK_DOT} color={look.tick} />
        ))}
      </Group>
    </Group>
  );
}

/**
 * The bar, its checkpoints and their words. `stage`: the stage under way (CARD_STAGES), STAGES once saved; `done`: the
 * bar has run to the end, green.
 */
export function ProgressWave({
  progress,
  stage,
  done,
  look,
  reduced,
}: {
  progress: SharedValue<number>;
  stage: number;
  done: boolean;
  look: CardLook;
  reduced: boolean;
}) {
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));
  const wave = useMemo(() => {
    const points = wavePoints(width);
    const lengths = waveLengths(points);
    return {
      points,
      lengths,
      path: Skia.Path.MakeFromSVGString(wavePath(points)),
      nodes: checkpoints(points, lengths),
    };
  }, [width]);
  const { points, lengths } = wave;
  const head = useDerivedValue(() => pointAlong(points, lengths, progress.get()));
  const headX = useDerivedValue(() => head.get().x);
  const headY = useDerivedValue(() => head.get().y);

  const halo = useSharedValue(0);
  useEffect(() => {
    if (reduced || done) return;
    halo.set(withRepeat(withTiming(1, { duration: HALO_MS, easing: EASE_IN_OUT }), -1, true));
    return () => cancelAnimation(halo);
  }, [reduced, done, halo]);
  const haloR = useDerivedValue(() => HALO_R * (1 + HALO_GROW * halo.get()));
  const haloOpacity = useDerivedValue(() => 0.2 - 0.15 * halo.get());

  return (
    <View>
      <View
        onLayout={onLayout}
        style={styles.bar}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID="capture-card-wave"
      >
        {width > 0 && wave.path ? (
          <Canvas style={[styles.canvas, { width: width + BLEED * 2 }]} pointerEvents="none" testID="capture-card-bar">
            <Group transform={[{ translateX: BLEED }, { translateY: BLEED }]}>
              <Path
                path={wave.path}
                style="stroke"
                strokeWidth={STROKE}
                strokeCap="round"
                strokeJoin="round"
                color={look.track}
              />
              <Path
                path={wave.path}
                style="stroke"
                strokeWidth={STROKE}
                strokeCap="round"
                strokeJoin="round"
                start={0}
                end={progress}
                color={look.ok}
              >
                {done ? null : <LinearGradient start={vec(0, 0)} end={vec(width, 0)} colors={[look.a, look.b]} />}
              </Path>
              {wave.nodes.map((at, i) => (
                <Checkpoint key={i} at={at} index={i} progress={progress} look={look} done={done} reduced={reduced} />
              ))}
              {done ? null : (
                <>
                  <Circle cx={headX} cy={headY} r={haloR} color={look.a} opacity={haloOpacity} />
                  <Circle cx={headX} cy={headY} r={HEAD_R} color={look.tick} />
                  <Circle cx={headX} cy={headY} r={HEAD_R} style="stroke" strokeWidth={HEAD_RING} color={look.a} />
                </>
              )}
            </Group>
          </Canvas>
        ) : null}
      </View>
      <View style={styles.labels} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {CARD_STAGES.map((s, i) => {
          const last = i === STAGES - 1;
          const finished = i < stage || done;
          const now = i === stage && !done;
          const x = wave.nodes[i]?.x ?? 0;
          return (
            <View
              key={s.now}
              style={[styles.label, last ? styles.end : { left: x - LABEL_BOX / 2 }]}
              testID={`capture-card-stage-${i}`}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.word,
                  last ? styles.right : null,
                  finished ? styles.on : now ? styles.now : null,
                  { color: now ? look.a : finished ? (done && last ? look.okInk : look.ink) : look.ink3 },
                ]}
              >
                {finished ? s.done : s.now}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // `.cj-pct`: 600 17/22, tabular, at least 48 wide.
  pct: {
    minWidth: 48,
    textAlign: "right",
    fontFamily: FONTS.semibold,
    fontSize: 17,
    lineHeight: 22,
  },
  bar: { height: WAVE_BOX },
  canvas: { position: "absolute", left: -BLEED, top: -BLEED, height: WAVE_BOX + BLEED * 2 },
  // `.cj-labels` (round 68): 18 tall, 4 under the bar, 13/18.
  labels: { height: 18, marginTop: 4 },
  label: { position: "absolute", top: 0, width: LABEL_BOX, alignItems: "center" },
  end: { right: 0, alignItems: "flex-end" },
  word: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18 },
  right: { textAlign: "right" },
  on: { fontFamily: FONTS.medium },
  now: { fontFamily: FONTS.semibold },
});
