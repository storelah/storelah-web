// Sign in's live week (board v127 round 96): the loop's timing, and the GL view's life on the screen. There is no GL in
// tests: expo-gl's mock hands over a context only when asked (__createContext), and the three.js scene is replaced by a
// stand-in, so three.js never loads here.
import { act, render, screen } from "@testing-library/react-native";
import * as ExpoGL from "expo-gl";
import * as Reanimated from "react-native-reanimated";

import { LiveWelcomePicture, SLOW_FRAME_MS } from "@/features/sign-in/LiveWeek";
import { WEEK_CALM, WEEK_LOOP, cardAt, weekAt } from "@/features/sign-in/weekLoop";
import { createWeekScene } from "@/features/sign-in/weekScene";

jest.mock("@/features/sign-in/weekScene", () => ({ createWeekScene: jest.fn() }));

const gl = {
  RENDERER: 0x1f01,
  getParameter: jest.fn(() => "Apple A19 Pro GPU"),
  drawingBufferWidth: 1179,
  drawingBufferHeight: 780,
  endFrameEXP: jest.fn(),
  finish: jest.fn(),
  flushEXP: jest.fn(),
};
const mockGL = ExpoGL as unknown as {
  __createContext: (gl: unknown) => Promise<void> | undefined;
  GLView: { destroyContextAsync: jest.Mock };
};
const create = createWeekScene as jest.Mock;
let scene: { draw: jest.Mock; drawsVisibly: jest.Mock; resize: jest.Mock; dispose: jest.Mock };

/** The GL view's context arrives, and the scene (loaded on demand) draws its first frame. */
async function contextArrives() {
  await act(async () => {
    await mockGL.__createContext(gl);
  });
}

/** Lets the frame loop run (requestAnimationFrame is a 0 ms timer in tests). */
async function aFewFrames() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
}

beforeEach(() => {
  scene = { draw: jest.fn(), drawsVisibly: jest.fn(() => true), resize: jest.fn(), dispose: jest.fn() };
  create.mockReset();
  create.mockReturnValue(scene);
  gl.flushEXP.mockReset();
  gl.getParameter.mockReset();
  gl.getParameter.mockReturnValue("Apple A19 Pro GPU");
});

afterEach(() => jest.restoreAllMocks());

describe("the week's loop", () => {
  it("is composed at its calm moment: every card in, the food lit, the bell at rest", () => {
    expect(weekAt(WEEK_CALM)).toEqual({ q: 1, lit: 1, lift: 1, a: 1, n: 1, swing: 0 });
    expect(cardAt(1, 10)).toEqual({ opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] });
  });

  it("starts empty, brings the question, the answer and the reminder in that order, and settles out at the end", () => {
    expect(weekAt(0)).toMatchObject({ q: 0, a: 0, n: 0, lit: 0 });
    expect(weekAt(800).q).toBe(1);
    expect(weekAt(800).a).toBe(0);
    expect(weekAt(2500).a).toBe(1);
    expect(weekAt(2500).n).toBe(0);
    expect(weekAt(3450).n).toBe(1);
    expect(weekAt(3300 + 150).swing).toBeGreaterThan(0); // the bell swings once the reminder lands
    expect(weekAt(WEEK_LOOP - 1)).toMatchObject({ q: 0, a: 0, n: 0, lit: 0 });
  });

  it("drops the reminder into place from above and lifts the question from below, 3 % small", () => {
    expect(cardAt(0, -16)).toEqual({ opacity: 0, transform: [{ translateY: -16 }, { scale: 0.97 }] });
    expect(cardAt(0, 10)).toEqual({ opacity: 0, transform: [{ translateY: 10 }, { scale: 0.97 }] });
  });
});

describe("the live week on Sign in", () => {
  it("shows the still drawing and the drawn bell until a GL context arrives, and never loads the scene", () => {
    render(<LiveWelcomePicture />);
    expect(screen.getByTestId("week-still")).toBeOnTheScreen();
    expect(screen.getByTestId("sign-in-week-gl")).toBeOnTheScreen();
    expect(screen.queryByTestId("sign-in-bell-3d")).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it("checks the composed frame really draws, draws it, swaps in the 3D bell, then runs the loop", async () => {
    render(<LiveWelcomePicture />);
    await contextArrives();
    expect(create).toHaveBeenCalledTimes(1);
    expect(scene.drawsVisibly).toHaveBeenCalledWith(WEEK_CALM, weekAt(WEEK_CALM));
    expect(scene.draw).toHaveBeenNthCalledWith(1, WEEK_CALM, weekAt(WEEK_CALM));
    expect(screen.getByTestId("sign-in-bell-3d")).toBeOnTheScreen();
    const composed = scene.draw.mock.calls.length;
    await aFewFrames();
    expect(scene.draw.mock.calls.length).toBeGreaterThan(composed);
  });

  it("never waits on the GL thread in the loop, and draws no oftener than a frame costs here", async () => {
    let now = 1000;
    jest.spyOn(performance, "now").mockImplementation(() => now);
    gl.flushEXP.mockImplementation(() => {
      now += 10; // a frame costs 10 ms here, so the loop leaves 10.5 between two (12.5, less 2 for a tick come early)
    });
    render(<LiveWelcomePicture />);
    await contextArrives();
    const waits = gl.flushEXP.mock.calls.length;
    await aFewFrames(); // the loop's first frame
    const drawn = scene.draw.mock.calls.length;
    await aFewFrames(); // the clock stands still: no frame
    expect(scene.draw).toHaveBeenCalledTimes(drawn);
    now += 10;
    await aFewFrames(); // 10 ms on: still none
    expect(scene.draw).toHaveBeenCalledTimes(drawn);
    now += 1;
    await aFewFrames(); // 11 ms on: one
    expect(scene.draw).toHaveBeenCalledTimes(drawn + 1);
    expect(gl.flushEXP).toHaveBeenCalledTimes(waits);
  });

  it("measures a slow renderer's frame once, not twice, before the still gives way", async () => {
    let now = 0;
    jest.spyOn(performance, "now").mockImplementation(() => now);
    gl.flushEXP.mockImplementation(() => {
      now += 1000; // the simulator's software renderer
    });
    render(<LiveWelcomePicture />);
    await contextArrives();
    expect(gl.flushEXP).toHaveBeenCalledTimes(2); // the first frame's compile, then one measured frame
    expect(screen.getByTestId("sign-in-bell-3d")).toBeOnTheScreen();
  });

  it("holds the composed frame, no loop, where a frame takes too long for it", async () => {
    let now = 0;
    jest.spyOn(performance, "now").mockImplementation(() => now);
    gl.flushEXP.mockImplementation(() => {
      now += SLOW_FRAME_MS + 1;
    });
    render(<LiveWelcomePicture />);
    await contextArrives();
    const drawn = scene.draw.mock.calls.length;
    await aFewFrames();
    expect(scene.draw).toHaveBeenCalledTimes(drawn);
    expect(scene.draw).toHaveBeenLastCalledWith(WEEK_CALM, weekAt(WEEK_CALM));
    expect(screen.getByTestId("sign-in-bell-3d")).toBeOnTheScreen();
    expect(screen.getByTestId("sign-in-question")).toHaveStyle({ opacity: 1 });
  });

  it("under Reduce Motion holds that one composed frame: no loop, every card in place", async () => {
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    render(<LiveWelcomePicture />);
    await contextArrives();
    await aFewFrames();
    expect(scene.draw).toHaveBeenCalledTimes(1);
    expect(scene.draw).toHaveBeenCalledWith(WEEK_CALM, weekAt(WEEK_CALM));
    expect(gl.flushEXP).toHaveBeenCalledTimes(1); // that frame finished before the still gives way, nothing measured
    expect(screen.getByTestId("week-still")).toBeOnTheScreen();
    expect(screen.getByTestId("sign-in-question")).toHaveStyle({ opacity: 1 });
  });

  it("keeps the still drawing for good when the context cannot take the scene, and lets the context go", async () => {
    create.mockImplementation(() => {
      throw new Error("no half floats, no nothing");
    });
    render(<LiveWelcomePicture />);
    await contextArrives();
    expect(screen.getByTestId("week-still")).toBeOnTheScreen();
    expect(screen.queryByTestId("sign-in-week-gl")).toBeNull();
    expect(screen.queryByTestId("sign-in-bell-3d")).toBeNull();
    expect(mockGL.GLView.destroyContextAsync).toHaveBeenCalledWith(gl);
  });

  it("keeps the still drawing for good where the renderer draws on the CPU, and never sets the scene up", async () => {
    for (const name of ["Apple Software Renderer", "Google SwiftShader", "llvmpipe (LLVM 17.0.6, 256 bits)"]) {
      create.mockClear();
      mockGL.GLView.destroyContextAsync.mockClear();
      gl.getParameter.mockReturnValue(name);
      const view = render(<LiveWelcomePicture />);
      await contextArrives();
      expect(gl.getParameter).toHaveBeenCalledWith(gl.RENDERER);
      expect(create).not.toHaveBeenCalled();
      expect(screen.getByTestId("week-still")).toBeOnTheScreen();
      expect(screen.queryByTestId("sign-in-week-gl")).toBeNull();
      expect(screen.queryByTestId("sign-in-bell-3d")).toBeNull();
      expect(mockGL.GLView.destroyContextAsync).toHaveBeenCalledWith(gl);
      view.unmount();
    }
  });

  it("keeps the still drawing for good when the composed frame reads back with nothing drawn", async () => {
    scene.drawsVisibly.mockReturnValue(false);
    render(<LiveWelcomePicture />);
    await contextArrives();
    expect(scene.draw).not.toHaveBeenCalled();
    expect(scene.dispose).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("week-still")).toBeOnTheScreen();
    expect(screen.queryByTestId("sign-in-week-gl")).toBeNull();
    expect(screen.queryByTestId("sign-in-bell-3d")).toBeNull();
    expect(mockGL.GLView.destroyContextAsync).toHaveBeenCalledWith(gl);
  });

  it("stops the loop, frees the scene and destroys the context on leaving the screen", async () => {
    const view = render(<LiveWelcomePicture />);
    await contextArrives();
    view.unmount();
    const drawn = scene.draw.mock.calls.length;
    await aFewFrames();
    expect(scene.draw).toHaveBeenCalledTimes(drawn);
    expect(scene.dispose).toHaveBeenCalledTimes(1);
    expect(mockGL.GLView.destroyContextAsync).toHaveBeenCalledWith(gl);
  });
});
