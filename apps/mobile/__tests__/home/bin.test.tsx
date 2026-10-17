// Home's save moment (features/home/bin.ts, BinFlight.tsx): a saved row crumples into a paper ball, flies into its app's
// name and the name shines blue; under Reduce Motion the row only fades and the name glows. The steps run in order, a
// new save or a recording replaces or ends the run, and a step from a run that was replaced changes nothing.
import { act, render, screen, waitFor } from "@testing-library/react-native";
import * as Reanimated from "react-native-reanimated";

import {
  BIN_ARC,
  BIN_EDGE,
  BIN_IDLE,
  aimBin,
  binPath,
  binReducer,
  litName,
  type BinStart,
  type BinState,
} from "@/features/home/bin";
import { BinLayer, NameShine, useBin } from "@/features/home/BinFlight";
import { haptic } from "@/ui/haptics";

const ROW = { x: 16, y: 500, width: 340, height: 56 };
const NAME = { x: 16, y: 300, width: 120, height: 36 };
const BOUNDS = { width: 390, height: 700 };

const run = (over: Partial<BinStart> = {}): BinStart => ({
  key: "a",
  slug: "money",
  title: "Nasi lemak 12",
  from: ROW,
  reduced: false,
  ...over,
});

type Run = Exclude<BinState, { phase: "idle" }>;
/** A run just started, as a value to set a phase on. */
const started = (over: Partial<BinStart> = {}): Run => binReducer(BIN_IDLE, { type: "start", run: run(over) }) as Run;

const steps = (events: Parameters<typeof binReducer>[1][], from: BinState = BIN_IDLE) =>
  events.reduce<BinState[]>((acc, e) => [...acc, binReducer(acc[acc.length - 1] ?? from, e)], []).map((s) => s.phase);

afterEach(() => {
  act(() => useBin.setState({ state: BIN_IDLE }));
  jest.restoreAllMocks();
});

describe("binReducer", () => {
  it("crumples, flies into the name, shines, then rests", () => {
    expect(
      steps([
        { type: "start", run: run() },
        { type: "crumpled", key: "a", to: NAME, bounds: BOUNDS },
        { type: "done", key: "a" },
        { type: "done", key: "a" },
      ]),
    ).toEqual(["crumple", "fly", "shine", "idle"]);
  });

  it("aims the flight from the row's centre to the name's", () => {
    const flying = binReducer(binReducer(BIN_IDLE, { type: "start", run: run() }), {
      type: "crumpled",
      key: "a",
      to: NAME,
      bounds: BOUNDS,
    });
    expect(flying).toMatchObject({ phase: "fly", dx: 76 - 186, dy: 318 - 528 });
  });

  it("keeps waiting while crumpling: only the crumple's end moves it on", () => {
    expect(
      steps([
        { type: "start", run: run() },
        { type: "done", key: "a" },
      ]),
    ).toEqual(["crumple", "crumple"]);
  });

  it("tosses the ball away when the switcher does not show the app", () => {
    expect(
      steps([
        { type: "start", run: run() },
        { type: "crumpled", key: "a", to: null, bounds: BOUNDS },
        { type: "done", key: "a" },
      ]),
    ).toEqual(["crumple", "toss", "idle"]);
  });

  it("is replaced by another save, and drops the replaced run's late steps", () => {
    expect(
      steps([
        { type: "start", run: run() },
        { type: "start", run: run({ key: "b", slug: "gym" }) },
        { type: "crumpled", key: "a", to: NAME, bounds: BOUNDS },
        { type: "done", key: "a" },
        { type: "crumpled", key: "b", to: NAME, bounds: BOUNDS },
      ]),
    ).toEqual(["crumple", "crumple", "crumple", "crumple", "fly"]);
    const shining = binReducer(
      { ...started(), phase: "shine" },
      {
        type: "start",
        run: run({ key: "b" }),
      },
    );
    expect(shining).toMatchObject({ phase: "crumple", key: "b" });
  });

  it("ends at once when a recording starts, whatever it was doing", () => {
    for (const phase of ["crumple", "fly", "shine", "fade", "glow"] as const) {
      const state: Run = { ...started(), phase };
      expect(binReducer(state, { type: "cancel" })).toBe(BIN_IDLE);
    }
  });

  it("under Reduce Motion only fades the row, then glows the name, with no flight", () => {
    expect(
      steps([
        { type: "start", run: run({ reduced: true }) },
        { type: "crumpled", key: "a", to: NAME, bounds: BOUNDS },
        { type: "done", key: "a" },
        { type: "done", key: "a" },
      ]),
    ).toEqual(["fade", "fade", "glow", "idle"]);
    // Saved nowhere it can name: the fade is all.
    expect(
      steps([
        { type: "start", run: run({ reduced: true, slug: null }) },
        { type: "done", key: "a" },
      ]),
    ).toEqual(["fade", "idle"]);
  });
});

describe("litName", () => {
  it("lights the app's name only once the ball has landed (or, reduced, the row has faded)", () => {
    const base = started();
    expect(litName(base)).toBeNull();
    expect(litName({ ...base, phase: "fly" })).toBeNull();
    expect(litName({ ...base, phase: "shine" })).toEqual({ slug: "money", kind: "shine" });
    expect(litName({ ...base, phase: "glow" })).toEqual({ slug: "money", kind: "glow" });
    expect(litName(BIN_IDLE)).toBeNull();
  });
});

describe("the flight", () => {
  it("lands inside the window when the name is past its edge", () => {
    const off = { x: 520, y: 300, width: 120, height: 36 };
    expect(aimBin(ROW, off, BOUNDS).dx).toBe(BOUNDS.width - BIN_EDGE - 186);
  });

  it("starts at the row, ends at the name, and arcs up on the way", () => {
    const start = binPath(0, 100, -200);
    expect(start.x).toBeCloseTo(0);
    expect(start.y).toBeCloseTo(0);
    const end = binPath(1, 100, -200);
    expect(end.x).toBeCloseTo(100);
    expect(end.y).toBeCloseTo(-200);
    expect(binPath(0.5, 100, -200)).toEqual({ x: 50, y: -100 - BIN_ARC });
  });
});

describe("drawing it", () => {
  const glowing = (): Run => ({ ...started(), phase: "glow" });

  it("lights the landed app's name, not the others, and settles it back when the light has run", () => {
    // Hold the animations where they start (the mock would finish them as they are made).
    jest.spyOn(Reanimated, "withTiming").mockImplementation(((v: number) => v) as typeof Reanimated.withTiming);
    act(() => useBin.setState({ state: glowing() }));
    render(
      <>
        <NameShine slug="money" name="Money" />
        <NameShine slug="gym" name="Gym" />
      </>,
    );
    expect(screen.getByTestId("home-app-lit-money")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-app-lit-gym")).toBeNull();
    act(() => useBin.getState().send({ type: "done", key: "a" }));
    expect(screen.queryByTestId("home-app-lit-money")).toBeNull();
  });

  it("runs the reduced fade and glow through to rest, with no landing haptic", async () => {
    const light = jest.spyOn(haptic, "light");
    render(
      <>
        <BinLayer stopped={false} />
        <NameShine slug="money" name="Money" />
      </>,
    );
    act(() => useBin.getState().send({ type: "start", run: run({ reduced: true }) }));
    await waitFor(() => expect(useBin.getState().state).toBe(BIN_IDLE));
    expect(screen.queryByTestId("home-bin-paper")).toBeNull();
    expect(light).not.toHaveBeenCalled();
  });

  it("stops the paper as a recording starts", () => {
    jest.spyOn(Reanimated, "withTiming").mockImplementation(((v: number) => v) as typeof Reanimated.withTiming);
    const { rerender } = render(<BinLayer stopped={false} />);
    act(() => useBin.getState().send({ type: "start", run: run() }));
    expect(screen.getByTestId("home-bin-paper")).toBeOnTheScreen();
    expect(screen.getByTestId("home-bin-ball")).toBeOnTheScreen();
    rerender(<BinLayer stopped />);
    expect(useBin.getState().state).toBe(BIN_IDLE);
    expect(screen.queryByTestId("home-bin-paper")).toBeNull();
  });
});
