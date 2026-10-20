// The voice level as the dock draws it (src/features/capture/meter.ts): the waveform's rolling window and bar
// geometry, the orb's four bars, and the hook that subscribes to the recorder only while recording.
import { act, renderHook } from "@testing-library/react-native";

import {
  ORB_BARS,
  SILENCE,
  WAVE_BARS,
  WAVE_GAP,
  WAVE_HEIGHT,
  WAVE_WIDTH,
  orbBar,
  pushLevel,
  useVoiceMeter,
  waveBars,
  type LevelSource,
} from "@/features/capture/meter";

describe("pushLevel", () => {
  it("keeps the last WAVE_BARS readings, newest at the right, clamped to 0..1", () => {
    let levels: number[] = [...SILENCE];
    levels = pushLevel(levels, 0.5);
    levels = pushLevel(levels, 2);
    levels = pushLevel(levels, Number.NaN);
    expect(levels).toHaveLength(WAVE_BARS);
    expect(levels.slice(-3)).toEqual([0.5, 1, 0]);
    expect(SILENCE.every((l) => l === 0)).toBe(true);
  });

  it("pads a short window with silence on the left", () => {
    expect(pushLevel([], 0.3)).toEqual([...Array.from({ length: WAVE_BARS - 1 }, () => 0), 0.3]);
  });
});

// A worklet as Reanimated runs it on the UI thread: its compiled code alone, with only the closure the plugin captured
// (none of this module's scope). A name the plugin did not capture throws there, as it does on the device.
function onUiThread<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const worklet = fn as unknown as { __closure?: Record<string, unknown>; __initData?: { code: string } };
  if (!worklet.__initData || !worklet.__closure) throw new Error(`${fn.name} is not a worklet`);
  const compiled = new Function(`"use strict"; return (${worklet.__initData.code});`)() as (...args: A) => R;
  const closure = worklet.__closure;
  return (...args: A) => compiled.apply({ __closure: closure }, args);
}

describe("on the UI thread", () => {
  it("draws the dock's waveform without a gap (the default must be captured, not a default parameter)", () => {
    const levels = pushLevel([...SILENCE], 0.8);
    expect(onUiThread(waveBars)(levels, 1, WAVE_WIDTH, WAVE_HEIGHT)).toEqual(
      waveBars(levels, 1, WAVE_WIDTH, WAVE_HEIGHT),
    );
    expect(onUiThread(waveBars)(levels, 0.5, 300, WAVE_HEIGHT, 4)).toEqual(waveBars(levels, 0.5, 300, WAVE_HEIGHT, 4));
  });

  it("draws the orb's bars", () => {
    expect(onUiThread(orbBar)(2, 0.6)).toEqual(orbBar(2, 0.6));
  });
});

describe("waveBars", () => {
  const slot = (WAVE_WIDTH - WAVE_GAP * (WAVE_BARS - 1)) / WAVE_BARS + WAVE_GAP;

  it("at rest fills the box edge to edge, every bar centred, louder taller and darker", () => {
    const levels = pushLevel([...SILENCE], 1);
    const bars = waveBars(levels, 1, WAVE_WIDTH, WAVE_HEIGHT);
    expect(bars).toHaveLength(WAVE_BARS);
    expect(bars[0].x).toBeCloseTo(0);
    const last = bars[bars.length - 1];
    expect(last.x + last.width).toBeCloseTo(WAVE_WIDTH);
    expect(last).toMatchObject({ y: 0, height: WAVE_HEIGHT, alpha: 1 });
    // Silence is a row of dots, a quarter ink.
    expect(bars[0]).toMatchObject({ height: 3, alpha: 0.25, y: (WAVE_HEIGHT - 3) / 2 });
  });

  it("right after a reading the newest waits past the right edge, then scrolls in by one slot", () => {
    const levels = pushLevel([...SILENCE], 0.5);
    const start = waveBars(levels, 0, WAVE_WIDTH, WAVE_HEIGHT);
    // The newest is off the canvas; the oldest sits where the second slot is.
    expect(start).toHaveLength(WAVE_BARS - 1);
    expect(start[0].x).toBeCloseTo(slot);
    const half = waveBars(levels, 0.5, WAVE_WIDTH, WAVE_HEIGHT);
    expect(half[0].x).toBeCloseTo(slot / 2);
    expect(half[half.length - 1].x).toBeCloseTo(WAVE_WIDTH - slot / 2 + WAVE_GAP);
  });
});

describe("orbBar", () => {
  it("rests at the web's sizes and stretches about its centre by its reach at full voice", () => {
    ORB_BARS.forEach((b, i) => {
      const rest = orbBar(i, 0);
      expect(rest).toEqual({ x: b.x, y: b.cy - b.h / 2, width: 8, height: b.h });
      const loud = orbBar(i, 5);
      expect(loud.height).toBeCloseTo(b.h * (1 + b.reach));
      expect(loud.y + loud.height / 2).toBeCloseTo(b.cy);
    });
  });
});

describe("useVoiceMeter", () => {
  function source() {
    let cb: ((l: number) => void) | null = null;
    const off = jest.fn(() => void (cb = null));
    const onLevel = jest.fn((next: (l: number) => void) => {
      cb = next;
      return off;
    });
    return { src: { onLevel } satisfies LevelSource, onLevel, off, emit: (l: number) => cb?.(l) };
  }

  it("listens only while recording, and goes back to silence when it ends", () => {
    const s = source();
    const { result, rerender } = renderHook(({ active }: { active: boolean }) => useVoiceMeter(s.src, active, false), {
      initialProps: { active: false },
    });
    expect(s.onLevel).not.toHaveBeenCalled();

    rerender({ active: true });
    expect(s.onLevel).toHaveBeenCalledTimes(1);
    act(() => {
      s.emit(0.4);
      s.emit(0.9);
    });
    expect(result.current.level.get()).toBe(0.9);
    expect(result.current.levels.get().slice(-2)).toEqual([0.4, 0.9]);
    // The scroll has run to its resting place (the mock jumps animations to their end).
    expect(result.current.shift.get()).toBe(1);

    rerender({ active: false });
    expect(s.off).toHaveBeenCalledTimes(1);
    expect(result.current.level.get()).toBe(0);
    expect(result.current.levels.get()).toEqual(SILENCE);
  });

  it("never subscribes to a recorder without a level", () => {
    const { result } = renderHook(() => useVoiceMeter({}, true, false));
    expect(result.current.levels.get()).toEqual(SILENCE);
  });
});
