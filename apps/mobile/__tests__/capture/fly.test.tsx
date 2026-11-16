// A filed card flies into its app (fly.ts, store/bin-targets.ts; MOTION.md "Fly to tile"): where it goes with a target
// registered, with none, and under Reduce Motion, and that it is dismissed only once its flight has ended.
import { act, render, renderHook, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import * as Reanimated from "react-native-reanimated";

import type { CaptureCard } from "@storelah/shared/capture/queue-core";

import { BinTarget } from "@/features/capture/BinTarget";
import { FLY_EDGE, FLY_LIFT, planFly, useFlight } from "@/features/capture/fly";
import { JobCardStack, cardAppSlug } from "@/features/capture/JobCardStack";
import { binTarget, nextBinTargetId, remeasureBinTargets, useBinTargets } from "@/store/bin-targets";
import { FINISH_MS } from "@/features/capture/progress";
import { FILED_REST_MS } from "@/store/dock";
import { haptic } from "@/ui/haptics";

// Focus is an effect that runs once the screen is shown; its cleanup is the blur.
let mockBlur: (() => void) | null = null;
jest.mock("expo-router", () => {
  const { useEffect } = jest.requireActual<typeof import("react")>("react");
  return {
    useFocusEffect: (effect: () => void | (() => void)) => {
      useEffect(() => {
        const cleanup = effect();
        mockBlur = typeof cleanup === "function" ? cleanup : null;
        return () => mockBlur?.();
      }, [effect]);
    },
  };
});

const WINDOW = { width: 390, height: 844 };
const CARD = { x: 19, y: 600, width: 352, height: 64 };

const card = (c: Partial<CaptureCard>): CaptureCard => ({
  key: "k",
  kind: "text",
  heard: "nasi lemak",
  state: "filed",
  createdAt: 0,
  ...c,
});

const pulse = () => ({ get: () => 1, set: jest.fn() }) as unknown as Reanimated.SharedValue<number>;

afterEach(() => {
  useBinTargets.setState({ targets: {} });
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe("planFly", () => {
  it("flies into a registered target's centre", () => {
    const to = { x: 16, y: 120, width: 170, height: 180 };
    expect(planFly({ reduced: false, from: CARD, to, window: WINDOW })).toEqual({
      kind: "fly",
      dx: 16 + 85 - (19 + 176),
      dy: 120 + 90 - (600 + 32),
      lands: true,
    });
  });

  it("keeps the target's centre inside the window", () => {
    const above = { x: 300, y: -400, width: 80, height: 80 };
    const plan = planFly({ reduced: false, from: CARD, to: above, window: WINDOW });
    expect(plan).toEqual({ kind: "fly", dx: 340 - 195, dy: FLY_EDGE - 632, lands: true });
  });

  it("lifts away with no target on screen, or a card that was never measured", () => {
    const lift = { kind: "fly", dx: 0, dy: FLY_LIFT, lands: false };
    expect(planFly({ reduced: false, from: CARD, to: null, window: WINDOW })).toEqual(lift);
    expect(planFly({ reduced: false, from: null, to: CARD, window: WINDOW })).toEqual(lift);
  });

  it("only fades under Reduce Motion, target or not", () => {
    expect(planFly({ reduced: true, from: CARD, to: CARD, window: WINDOW })).toEqual({ kind: "fade" });
    expect(planFly({ reduced: true, from: null, to: null, window: WINDOW })).toEqual({ kind: "fade" });
  });
});

describe("bin targets", () => {
  it("resolves the app a card went to: the saved table's, else the routed step's", () => {
    const result = { collection: { appSlug: "money" } } as unknown as CaptureCard["result"];
    expect(cardAppSlug(card({ result, stageDetail: { appSlug: "gym" } }))).toBe("money");
    expect(cardAppSlug(card({ stageDetail: { appSlug: "gym" } }))).toBe("gym");
    expect(cardAppSlug(card({}))).toBeNull();
  });

  it("registers while focused, keeps the latest registration, and forgets it on blur", () => {
    const { unmount } = render(
      <BinTarget slug="money">
        <Text>Money</Text>
      </BinTarget>,
    );
    const mine = binTarget("money");
    expect(mine).not.toBeNull();
    // A later view for the same app takes over; the first one's hand-back leaves it alone.
    const other = { id: nextBinTargetId(), rect: null, pulse: pulse(), measure: jest.fn() };
    act(() => useBinTargets.getState().register("money", other));
    act(() => mockBlur?.());
    expect(binTarget("money")).toBe(other);
    act(() => useBinTargets.getState().unregister("money", other.id));
    unmount();
    expect(binTarget("money")).toBeNull();
    expect(binTarget(null)).toBeNull();
  });

  it("measures every target again when a scroll comes to rest, and drops stale answers", () => {
    const a = { id: nextBinTargetId(), rect: null, pulse: pulse(), measure: jest.fn() };
    const b = { id: nextBinTargetId(), rect: null, pulse: pulse(), measure: jest.fn() };
    act(() => {
      useBinTargets.getState().register("money", a);
      useBinTargets.getState().register("gym", b);
    });
    remeasureBinTargets();
    expect(a.measure).toHaveBeenCalledTimes(1);
    expect(b.measure).toHaveBeenCalledTimes(1);
    const rect = { x: 1, y: 2, width: 3, height: 4 };
    act(() => useBinTargets.getState().setRect("money", a.id, rect));
    act(() => useBinTargets.getState().setRect("gym", a.id, rect));
    expect(binTarget("money")?.rect).toEqual(rect);
    expect(binTarget("gym")?.rect).toBeNull();
  });
});

describe("the flight", () => {
  /** A saved card's bar runs to the end and turns green (FINISH_MS), rests FILED_REST_MS, then flies. */
  const restThenFly = () => {
    act(() => jest.advanceTimersByTime(FINISH_MS));
    act(() => jest.advanceTimersByTime(FILED_REST_MS));
  };

  /** withTiming as the device runs it: the end callbacks wait until the test ends the animation. */
  function holdAnimations() {
    const ends: ((finished: boolean) => void)[] = [];
    jest.spyOn(Reanimated, "withTiming").mockImplementation(((to: number, _config: unknown, end?: () => void) => {
      if (end) ends.push(end);
      return to;
    }) as typeof Reanimated.withTiming);
    return ends;
  }

  it("dismisses a filed card only once its flight has ended, with one success haptic for the tick", () => {
    jest.useFakeTimers();
    const success = jest.spyOn(haptic, "success");
    const ends = holdAnimations();
    const target = { id: nextBinTargetId(), rect: CARD, pulse: pulse(), measure: jest.fn() };
    useBinTargets.setState({ targets: { money: target } });
    const onDismiss = jest.fn();
    const filed = card({ key: "fly-1", stageDetail: { appSlug: "money" } });
    render(<JobCardStack cards={[filed]} onDismiss={onDismiss} />);
    expect(success).toHaveBeenCalledTimes(1);
    // As the bar turns green at the end of its run, the app's view is measured again.
    expect(target.measure).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(FINISH_MS));
    expect(target.measure).toHaveBeenCalledTimes(1);

    act(() => jest.advanceTimersByTime(FILED_REST_MS));
    expect(ends).toHaveLength(1);
    expect(onDismiss).not.toHaveBeenCalled();

    act(() => ends[0](true));
    // scheduleOnRN: back on the RN runtime a tick later.
    act(() => jest.advanceTimersByTime(1));
    expect(onDismiss).toHaveBeenCalledWith("fly-1");
    expect(success).toHaveBeenCalledTimes(1);
  });

  it("stays when its flight is cut short", () => {
    jest.useFakeTimers();
    const ends = holdAnimations();
    const onDismiss = jest.fn();
    render(<JobCardStack cards={[card({ key: "fly-2" })]} onDismiss={onDismiss} />);
    restThenFly();
    act(() => ends[0](false));
    act(() => jest.advanceTimersByTime(1));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("only fades under Reduce Motion, then dismisses", () => {
    jest.useFakeTimers();
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    const timing = jest.spyOn(Reanimated, "withTiming");
    const onDismiss = jest.fn();
    render(<JobCardStack cards={[card({ key: "fly-3" })]} onDismiss={onDismiss} />);
    act(() => jest.advanceTimersByTime(0));
    act(() => jest.advanceTimersByTime(FILED_REST_MS + 1));
    // One animation, on opacity: to 0 over 200 ms, kept under the system setting.
    expect(timing).toHaveBeenCalledTimes(1);
    expect(timing).toHaveBeenCalledWith(
      0,
      expect.objectContaining({ duration: 200, reduceMotion: Reanimated.ReduceMotion.Never }),
      expect.any(Function),
    );
    expect(onDismiss).toHaveBeenCalledWith("fly-3");
    expect(screen.getByTestId("job-card-fly-3")).toBeOnTheScreen();
  });

  it("pulses the target when the card lands in it, and not when it lifts away", () => {
    jest.useFakeTimers();
    const { result } = renderHook(() => useFlight());
    const into = pulse();
    const done = jest.fn();
    act(() => result.current.launch({ kind: "fly", dx: -90, dy: -420, lands: true }, into, done));
    expect(into.set).toHaveBeenCalledTimes(1);
    const away = pulse();
    act(() => result.current.launch({ kind: "fly", dx: 0, dy: FLY_LIFT, lands: false }, away, done));
    expect(away.set).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(done).toHaveBeenCalledTimes(2);
  });
});
