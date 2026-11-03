// One to-do: a round checkbox, its title, and when it is due on the right, either as grey words (red when late) or as
// a tinted badge (Home's band). Without onToggle the box is drawn but not pressable. On a list parted above every row
// (Home's band) `topLine` draws the row's top edge; `accessory` is a button after it all.
//
// Ticking an open row confirms itself, the same on Home's band and an app page: a ring draws round the check like a
// short timer (WIDGET.task.confirmMs) while the title already reads done; a second tap meanwhile takes it back and
// nothing is saved. When the ring closes the check fills and onToggle runs (the change is made then, never before).
// Under Reduce Motion the ring stands whole for the same hold instead of sweeping. Ticking a done row (reopening it)
// runs onToggle at once. With `slideOut` the row slides out as it leaves its list once its own tick has been saved.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  FadeOutRight,
  ReduceMotion,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";

import { Badge } from "@/renderer/ListItem";
import { Icon } from "@/ui/Icon";
import { EASE_OUT } from "@/ui/motion";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { GLANCE_TEXT, useInk, WIDGET } from "@/ui/tokens";

import { badgeTone, type RowSize, type RowTone } from "./EntryRow";

export type TaskRowProps = {
  title: string;
  due?: { label: string; tone: RowTone };
  dueStyle: "text" | "badge";
  done: boolean;
  /** Runs once a tick is confirmed (its ring closed), or at once when a done row is ticked open again. */
  onToggle?: () => void;
  /**
   * The check's own words and state when it does more than tick (Home's band: "Mark TNB Paid", held while the row
   * leaves); the title, by default.
   */
  toggle?: {
    label?: string;
    /** What VoiceOver says while the ring runs ("Marking Paid, tap to cancel"); "<title>, tap to cancel" by default. */
    pendingLabel?: string;
    disabled?: boolean;
    testID?: string;
    haptic?: "light";
    /** "button" for a check that does one thing (marks it done) rather than switch both ways. */
    role?: "button";
  };
  size: RowSize;
  /** Taller than the size's own row; the words stay centred in it. */
  minHeight?: number;
  divider?: boolean;
  /** A 1 pt line on the row's top edge, its whole width. */
  topLine?: boolean;
  /** After everything: its own button (remove, dismiss). */
  accessory?: ReactNode;
  /** The row's words (title and due) open it: their own button beside the check, which only ticks. */
  onOpen?: () => void;
  /** Slides out when it leaves its list after its own tick was confirmed (a list that drops done rows). */
  slideOut?: boolean;
  onLayout?: (e: LayoutChangeEvent) => void;
  testID?: string;
};

const T = WIDGET.task;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const SLIDE_OUT = FadeOutRight.duration(220).easing(EASE_OUT);

/** Where a tick is: none, its ring running, or confirmed (the check filled until the row reads done). */
type Phase = "idle" | "ring" | "set";

export function TaskRow({
  title,
  due,
  dueStyle,
  done,
  onToggle,
  toggle,
  size,
  minHeight,
  divider = false,
  topLine = false,
  accessory,
  onOpen,
  slideOut = false,
  onLayout,
  testID,
}: TaskRowProps) {
  const ink = useInk();
  const box = T.check[size];
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<Phase>("idle");
  // A confirmed tick stays filled until the row reads done; read open again after that (the save failed), it is open.
  const [wasDone, setWasDone] = useState(done);
  if (wasDone !== done) {
    setWasDone(done);
    if (!done && phase === "set") setPhase("idle");
  }
  const progress = useSharedValue(0);
  /** The ring running now: one cancelled or replaced never confirms. */
  const run = useRef(0);
  const latest = useRef(onToggle);
  useEffect(() => {
    latest.current = onToggle;
  }, [onToggle]);
  // Gone (unmounted) mid-ring: nothing is saved.
  useEffect(
    () => () => {
      run.current += 1;
    },
    [],
  );

  const confirm = useCallback((id: number) => {
    if (id !== run.current) return;
    setPhase("set");
    latest.current?.();
  }, []);

  const press = useCallback(() => {
    if (done) {
      onToggle?.();
      return;
    }
    if (phase === "ring") {
      // Taken back before the ring closed: nothing was saved.
      run.current += 1;
      cancelAnimation(progress);
      progress.set(0);
      setPhase("idle");
      return;
    }
    if (phase === "set") return;
    const id = ++run.current;
    setPhase("ring");
    const end = (finished?: boolean) => {
      "worklet";
      if (finished) scheduleOnRN(confirm, id);
    };
    progress.set(0);
    progress.set(
      reduced
        ? // No sweep: the ring stands whole for the hold, then confirms.
          withDelay(
            T.confirmMs,
            withTiming(1, { duration: 0, reduceMotion: ReduceMotion.Never }, end),
            ReduceMotion.Never,
          )
        : withTiming(1, { duration: T.confirmMs, easing: Easing.linear, reduceMotion: ReduceMotion.Never }, end),
    );
  }, [done, phase, onToggle, progress, reduced, confirm]);

  const filled = done || phase === "set";
  const looksDone = filled || phase === "ring";
  const r = (box - T.ring) / 2;
  const length = 2 * Math.PI * r;
  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: reduced ? 0 : length * (1 - progress.get()) }));
  const circle = (
    <View
      testID={filled ? "task-check-on" : "task-check-off"}
      style={[
        styles.box,
        { width: box, height: box, borderRadius: box / 2 },
        filled ? { backgroundColor: ink.ink } : { borderWidth: 1.5, borderColor: ink.ink3 },
      ]}
    >
      {filled ? <Icon name="check" size={box - 6} strokeWidth={2.4} tone="onStrong" /> : null}
      {phase === "ring" ? (
        <Svg width={box} height={box} style={styles.ring} pointerEvents="none" testID="task-ring">
          <AnimatedCircle
            cx={box / 2}
            cy={box / 2}
            r={r}
            fill="none"
            stroke={ink.ink}
            strokeWidth={T.ring}
            strokeLinecap="round"
            strokeDasharray={`${length} ${length}`}
            animatedProps={ringProps}
            rotation={-90}
            origin={`${box / 2}, ${box / 2}`}
          />
        </Svg>
      ) : null}
    </View>
  );
  const words = (
    <>
      <Text
        tone={looksDone ? "ink3" : "ink"}
        style={[styles.title, looksDone ? styles.struck : null]}
        numberOfLines={1}
        accessibilityLabel={due ? `${title}, ${due.label}` : title}
      >
        {title}
      </Text>
      {due ? (
        dueStyle === "badge" ? (
          <Badge tone={badgeTone(due.tone)} testID="task-due">
            {due.label}
          </Badge>
        ) : (
          <Text
            tabular
            style={[GLANCE_TEXT.line, { color: due.tone === "bad" ? ink.bad : ink.ink3 }]}
            numberOfLines={1}
            testID="task-due"
          >
            {due.label}
          </Text>
        )
      ) : null}
    </>
  );
  const label = phase === "ring" ? (toggle?.pendingLabel ?? `${title}, tap to cancel`) : (toggle?.label ?? title);
  return (
    <Animated.View
      exiting={slideOut && phase === "set" && !reduced ? SLIDE_OUT : undefined}
      style={[
        styles.row,
        size === "paper" && styles.inset,
        { minHeight: Math.max(minHeight ?? 0, T[size]), gap: T.gap[size] },
      ]}
      onLayout={onLayout}
      testID={testID ?? "task-row"}
    >
      {topLine ? <View pointerEvents="none" style={[styles.topLine, { backgroundColor: ink.line }]} /> : null}
      {onToggle ? (
        <PressableScale
          onPress={press}
          disabled={toggle?.disabled || phase === "set"}
          accessibilityRole={toggle?.role ?? "checkbox"}
          accessibilityLabel={label}
          accessibilityState={{ checked: filled, disabled: toggle?.disabled, busy: phase === "ring" }}
          haptic={toggle?.haptic ?? "selection"}
          testID={toggle?.testID ?? "task-toggle"}
        >
          {circle}
        </PressableScale>
      ) : (
        <View
          accessible
          accessibilityRole="checkbox"
          accessibilityLabel={title}
          accessibilityState={{ checked: done, disabled: true }}
        >
          {circle}
        </View>
      )}
      {onOpen ? (
        <PressableScale
          onPress={onOpen}
          feedback="opacity"
          accessibilityRole="button"
          accessibilityLabel={due ? `${title}, ${due.label}` : title}
          accessibilityHint="Opens this entry"
          style={[styles.open, { gap: T.gap[size] }]}
          testID={testID ? `${testID}-open` : "task-open"}
        >
          {words}
        </PressableScale>
      ) : (
        words
      )}
      {accessory}
      {divider ? (
        <View pointerEvents="none" testID="row-divider" style={[styles.divider, { backgroundColor: ink.line }]} />
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  // On Home's receipt a row runs the phone's width, its words inset (`poc.html` .erow).
  inset: { paddingHorizontal: 16 },
  box: { alignItems: "center", justifyContent: "center" },
  ring: { position: "absolute", top: -1.5, left: -1.5 },
  title: { flex: 1, minWidth: 0 },
  open: { flex: 1, minWidth: 0, alignSelf: "stretch", flexDirection: "row", alignItems: "center" },
  struck: { textDecorationLine: "line-through" },
  divider: { position: "absolute", left: 0, right: 0, bottom: 0, height: 1 },
  topLine: { position: "absolute", left: 0, right: 0, top: 0, height: 1 },
});
