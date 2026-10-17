// The live capture orb (src/features/capture/GlassOrb.tsx): the bands' clocks (the shared MOTION.orbDrift, easing
// between rest and recording, stepping at 30 fps at rest), the web's wave shape, and no drift under Reduce Motion, while
// something covers the tabs or while the app is not active.
import { act, render } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";
import * as Reanimated from "react-native-reanimated";

import { DRIFT_MS, GlassOrb, IDLE_FRAME_MS, advance, cadence, wavePath } from "@/features/capture/GlassOrb";
import { MOTION } from "@/ui/tokens";

const level = { get: () => 0, set: () => {}, value: 0 } as unknown as Reanimated.SharedValue<number>;

/** The app's state as AppState reports it (jest's react-native leaves `currentState` a mock, never "active"). */
function setAppState(state: AppStateStatus) {
  Object.defineProperty(AppState, "currentState", { value: state, configurable: true, writable: true });
}

beforeEach(() => setAppState("active"));
afterEach(() => jest.restoreAllMocks());

describe("DRIFT_MS", () => {
  it("is the shared orb drift, so the web and the app keep one pace", () => {
    expect(DRIFT_MS).toEqual({
      a: { idle: MOTION.orbDrift.idle.aMs, live: MOTION.orbDrift.live.aMs },
      b: { idle: MOTION.orbDrift.idle.bMs, live: MOTION.orbDrift.live.bMs },
    });
  });
});

describe("advance", () => {
  it("sweeps once per period at rest and while recording, and in between while the pace eases", () => {
    expect(advance(0, DRIFT_MS.a.idle / 2, 0, DRIFT_MS.a.idle, DRIFT_MS.a.live)).toBeCloseTo(0.5);
    expect(advance(0.5, DRIFT_MS.a.idle / 2, 0, DRIFT_MS.a.idle, DRIFT_MS.a.live)).toBeCloseTo(0);
    expect(advance(0, DRIFT_MS.b.live / 4, 1, DRIFT_MS.b.idle, DRIFT_MS.b.live)).toBeCloseTo(0.25);
    const mid = advance(0, 1_000, 0.5, DRIFT_MS.a.idle, DRIFT_MS.a.live);
    expect(mid).toBeGreaterThan(1_000 / DRIFT_MS.a.idle);
    expect(mid).toBeLessThan(1_000 / DRIFT_MS.a.live);
  });
});

describe("cadence", () => {
  /** Runs `frames` frames of `dt` ms through cadence: the steps taken and the time they add up to. */
  function run(frames: number, dt: number, pace: number) {
    let banked = 0;
    const steps: number[] = [];
    for (let i = 0; i < frames; i++) {
      const [step, rest] = cadence(banked, dt, pace);
      banked = rest;
      if (step > 0) steps.push(step);
    }
    return { steps, total: steps.reduce((a, b) => a + b, 0) + banked };
  }

  it("steps at 30 fps at rest, on a 60 Hz and a 120 Hz display, losing no time", () => {
    const at60 = run(60, 1000 / 60, 0);
    expect(at60.steps).toHaveLength(30);
    expect(at60.total).toBeCloseTo(1000);
    const at120 = run(120, 1000 / 120, 0);
    expect(at120.steps).toHaveLength(30);
    expect(at120.steps.every((s) => s >= IDLE_FRAME_MS - 0.01)).toBe(true);
    expect(at120.total).toBeCloseTo(1000);
  });

  it("keeps every frame while recording or easing toward it", () => {
    expect(run(60, 1000 / 60, 1).steps).toHaveLength(60);
    expect(run(60, 1000 / 60, 0.2).steps).toHaveLength(60);
  });

  it("takes a late frame at once and does not bank it", () => {
    expect(cadence(0, 50, 0)).toEqual([50, 0]);
    expect(cadence(0, 10, 0)).toEqual([0, 10]);
  });
});

describe("wavePath", () => {
  it("is the web's wave: period 100 from x = -100 to 300, closed below the orb", () => {
    // Byte for byte what the web's GlassOrb draws (float noise included).
    expect(wavePath(60, 7)).toBe(
      "M-100 60 C-83.3 53 -66.7 53 -50 60 S-16.700000000000003 67 0 60 S33.3 53 50 60 S83.3 67 100 60 " +
        "S133.3 53 150 60 S183.3 67 200 60 S233.3 53 250 60 S283.3 67 300 60 V140 H-100 Z",
    );
  });
});

describe("GlassOrb", () => {
  it("drifts on a frame callback, and stands still under Reduce Motion", () => {
    const handle = { setActive: jest.fn(), isActive: false, callbackId: 1 };
    const frame = jest.spyOn(Reanimated, "useFrameCallback").mockReturnValue(handle);
    const { rerender } = render(<GlassOrb size={56} live={false} level={level} />);
    expect(frame).toHaveBeenLastCalledWith(expect.any(Function), true);
    expect(handle.setActive).toHaveBeenLastCalledWith(true);

    // Turned on while the orb is showing: the running clock stops, not just the next one.
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    rerender(<GlassOrb size={56} live level={level} />);
    expect(handle.setActive).toHaveBeenLastCalledWith(false);
  });

  it("stops while something covers it, except while recording", () => {
    const handle = { setActive: jest.fn(), isActive: false, callbackId: 1 };
    const frame = jest.spyOn(Reanimated, "useFrameCallback").mockReturnValue(handle);
    const { rerender } = render(<GlassOrb size={56} live={false} level={level} awake={false} />);
    expect(frame).toHaveBeenLastCalledWith(expect.any(Function), false);
    expect(handle.setActive).toHaveBeenLastCalledWith(false);

    rerender(<GlassOrb size={56} live level={level} awake={false} />);
    expect(handle.setActive).toHaveBeenLastCalledWith(true);
    rerender(<GlassOrb size={56} live={false} level={level} awake />);
    expect(handle.setActive).toHaveBeenLastCalledWith(true);
  });

  it("stops while the app is not active, and drifts again when it comes back", () => {
    const handle = { setActive: jest.fn(), isActive: false, callbackId: 1 };
    jest.spyOn(Reanimated, "useFrameCallback").mockReturnValue(handle);
    const listeners = new Set<(s: AppStateStatus) => void>();
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    });
    const move = (next: AppStateStatus) =>
      act(() => {
        setAppState(next);
        listeners.forEach((l) => l(next));
      });

    render(<GlassOrb size={56} live={false} level={level} />);
    expect(handle.setActive).toHaveBeenLastCalledWith(true);
    move("background");
    expect(handle.setActive).toHaveBeenLastCalledWith(false);
    move("active");
    expect(handle.setActive).toHaveBeenLastCalledWith(true);
  });
});
