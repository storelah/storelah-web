// The live capture orb (src/features/capture/GlassOrb.tsx): the bands' clocks (the shared MOTION.orbDrift, easing
// between rest and recording), the web's wave shape, and no drift at all under Reduce Motion.
import { render } from "@testing-library/react-native";
import * as Reanimated from "react-native-reanimated";

import { DRIFT_MS, GlassOrb, advance, wavePath } from "@/features/capture/GlassOrb";
import { MOTION } from "@/ui/tokens";

const level = { get: () => 0, set: () => {}, value: 0 } as unknown as Reanimated.SharedValue<number>;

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
});
