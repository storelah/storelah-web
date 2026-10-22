// The motion rules that code can check (04-DESIGN-SYSTEM.md "Motion gate", MOTION.md): every file that animates is
// named in MOTION.md, and Reduce Motion turns a stack's push into a cross-fade.
import { renderHook } from "@testing-library/react-native";
import * as Reanimated from "react-native-reanimated";

import { useStackMotion } from "@/ui/motion";

import { APP_ROOT as ROOT, basename, join, read, relative, sources } from "../../test-utils/sources";

const MOTION_MD = read(join(ROOT, "MOTION.md"));

/**
 * A file animates when it drives a value over time, mounts or unmounts with a layout animation, moves with a layout
 * transition (Reanimated's `*Transition`, whatever prop or variable carries it), or morphs a chart. A plain prop named
 * `layout` (a chart's "inline" or "fill") is not one.
 */
const ANIMATES =
  /\b(withTiming|withSpring|withRepeat|withDecay|useFrameCallback)\(|new Keyframe\(|\b(entering|exiting)=\{|\b(Linear|Fading|Sequenced|Jumping|Curved|EntryExit)Transition\b|type: "timing"/;

afterEach(() => jest.restoreAllMocks());

describe("MOTION.md", () => {
  const animated = [...sources(join(ROOT, "src")), ...sources(join(ROOT, "app"))]
    .filter((f) => !f.endsWith(join("ui", "motion.ts")))
    .filter((f) => ANIMATES.test(read(f)));

  it("finds the app's animations", () => {
    expect(animated.length).toBeGreaterThan(10);
  });

  it("counts a layout transition however it is passed, but not a plain prop named layout", () => {
    expect(ANIMATES.test("<Animated.View layout={LinearTransition.duration(200)} />")).toBe(true);
    expect(ANIMATES.test("const layout = reduced ? undefined : LinearTransition.duration(300);")).toBe(true);
    expect(ANIMATES.test("<Animated.View entering={FADE_IN} />")).toBe(true);
    expect(ANIMATES.test('<BarChart layout={inline ? "inline" : "fill"} />')).toBe(false);
    expect(ANIMATES.test("<Bento layout={plan} />")).toBe(false);
  });

  it.each(animated.map((f) => [relative(ROOT, f), basename(f)]))("names %s", (_path, name) => {
    // The file name on its own, not as the tail of a longer one (Menu.tsx is not ComponentMenu.tsx).
    const named = new RegExp(`(^|[^A-Za-z])${name.replace(".", "\\.")}`).test(MOTION_MD);
    expect(named).toBe(true);
  });
});

describe("useStackMotion", () => {
  it("leaves the platform's push alone", () => {
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(false);
    expect(renderHook(() => useStackMotion()).result.current).toEqual({});
  });

  it("cross-fades under Reduce Motion, the swipe back included", () => {
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    expect(renderHook(() => useStackMotion()).result.current).toEqual({
      animation: "fade",
      animationMatchesGesture: true,
    });
  });
});
