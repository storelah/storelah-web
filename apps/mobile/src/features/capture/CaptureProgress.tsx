// The capture card's progress (`poc.html` v70 .mic-job: .cj-pct, .cj-svg, .cj-labels), drawn from progress.ts: a blue
// percentage counting up, a 10 pt bar riding a gentle wave over a light track, a checkpoint per stage that fills blue
// and pops with a white tick as the bar reaches it, a white head with a soft pulsing halo at the bar's end, and under
// each checkpoint its word: blue and bold while it works ("Sending", "Understanding", "Saving"), ink once done ("Sent",
// "Understood", "Saved"), the last one at the right. Saved, the bar runs to the end and it all turns green.
//
// The bar moves every frame on the UI thread (a frame callback reading the clock against the card's pace; Skia draws
// from shared values), so React renders only when a stage changes and when the percentage's figure does. Under Reduce
// Motion the halo does not pulse and the checkpoints do not pop; the bar still advances.
//
// The stage's mark leads the title row (round 44, StageMark): a 32 pt sticker for the stage under way (an outbox tray
// Sending, a light bulb Understanding, an inbox tray Saving), and once saved a plain 22 pt green tick on the card's
// white, no box. One mark gives way to the next in a 150 ms cross-fade; under Reduce Motion it swaps at once.
import { Canvas, Circle, Group, LinearGradient, Path, Skia, vec } from "@shopify/react-native-skia";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeOut,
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
import Svg, { Path as SvgPath } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { CARD_STAGES, cardStage } from "@storelah/shared/capture/capture-stage";

import { EASE_IN_OUT } from "@/ui/motion";
import { Sticker, type StickerId } from "@/ui/Sticker";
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

/** The stage mark's slot and sticker (`.cj-stk`: 32 pt), the saved tick's glyph and its stroke (R44 section 6). */
export const MARK_SIZE = 32;
export const TICK_SIZE = 22;
export const TICK_STROKE = 2.5;
/** One mark gives way to the next in this long (`cjDraw`: 150 ms, linear). */
export const MARK_FADE_MS = 150;
const MARK_IN = FadeIn.duration(MARK_FADE_MS);
const MARK_OUT = FadeOut.duration(MARK_FADE_MS);

/** A stage's mark: its sticker, or "saved", the plain tick. */
export type StageMarkKind = Extract<StickerId, "outbox" | "bulb" | "inbox"> | "saved";

/** Which mark a card on `stage` (an index of CARD_STAGES; STAGES once saved) shows. */
export function stageMarkOf(stage: number): StageMarkKind {
  if (stage >= STAGES) return "saved";
  return (["outbox", "bulb", "inbox"] as const)[Math.max(0, Math.min(stage, 2))];
}

/** The saved tick (`.cj-tick`): a check in the card's green, no box, centred in the mark's slot. */
function SavedTick({ color }: { color: string }) {
  return (
    <Svg width={TICK_SIZE} height={TICK_SIZE} viewBox="0 0 24 24" testID="capture-card-tick">
      <SvgPath
        d="M5 12.5 10 17 19 7"
        fill="none"
        stroke={color}
        strokeWidth={TICK_STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * The stage's mark at the left of the title row: the Fluent sticker of `stage` (an index of CARD_STAGES: an outbox
 * tray, a light bulb, an inbox tray), or the plain green tick once `done`. Marks cross-fade as the stage moves on; under
 * Reduce Motion they swap at once. Decorative: the card's label says the stage.
 */
export function StageMark({
  stage,
  done,
  look,
  reduced,
}: {
  stage: number;
  done: boolean;
  look: CardLook;
  reduced: boolean;
}) {
  const kind: StageMarkKind = done ? "saved" : stageMarkOf(stage);
  return (
    <View
      style={styles.mark}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="capture-card-mark"
    >
      <Animated.View
        key={kind}
        entering={reduced ? undefined : MARK_IN}
        exiting={reduced ? undefined : MARK_OUT}
        style={styles.markFace}
        testID={`capture-card-mark-${kind}`}
      >
        {kind === "saved" ? <SavedTick color={look.ok} /> : <Sticker id={kind} size={MARK_SIZE} />}
      </Animated.View>
    </View>
  );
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

/** One checkpoint: a ring on the track, filled with a white tick once the bar reaches it, popping as it does. */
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
  const tick = useMemo(
    () => Skia.Path.MakeFromSVGString(`M${at.x - 3.4} ${at.y + 0.2} l2.3 2.3 4.6 -4.8`),
    [at.x, at.y],
  );
  return (
    <Group origin={vec(at.x, at.y)} transform={transform}>
      <Circle cx={at.x} cy={at.y} r={NODE_R} color={fill} />
      <Circle cx={at.x} cy={at.y} r={NODE_R} style="stroke" strokeWidth={NODE_RING} color={ring} />
      {tick ? (
        <Path
          path={tick}
          style="stroke"
          strokeWidth={2.2}
          strokeCap="round"
          strokeJoin="round"
          color={look.tick}
          opacity={on}
        />
      ) : null}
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
          <Canvas style={{ width, height: WAVE_BOX }} pointerEvents="none" testID="capture-card-bar">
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
  // `.cj-stk`: 32 square, 2 nearer the title than the row's gap.
  mark: { width: MARK_SIZE, height: MARK_SIZE, marginRight: -2 },
  markFace: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  pct: {
    minWidth: 44,
    textAlign: "right",
    fontFamily: FONTS.semibold,
    fontSize: 17,
    lineHeight: 22,
  },
  bar: { height: WAVE_BOX },
  // `.cj-labels`: 16 tall, 2 under the bar, 12/16.
  labels: { height: 16, marginTop: 2 },
  label: { position: "absolute", top: 0, width: LABEL_BOX, alignItems: "center" },
  end: { right: 0, alignItems: "flex-end" },
  word: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 16 },
  right: { textAlign: "right" },
  on: { fontFamily: FONTS.medium },
  now: { fontFamily: FONTS.semibold },
});
