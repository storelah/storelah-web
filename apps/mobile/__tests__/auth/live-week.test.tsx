// Sign in's live week (board v127 round 96): the loop's timing, and the GL view's life on the screen. There is no GL in
// tests: expo-gl's mock hands over a context only when asked (__createContext), and the three.js scene is replaced by a
// stand-in, so three.js never loads here.
import { act, render, screen } from "@testing-library/react-native";
import * as ExpoGL from "expo-gl";
import * as Reanimated from "react-native-reanimated";

import { LiveWelcomePicture } from "@/features/sign-in/LiveWeek";
import { WEEK_CALM, WEEK_LOOP, cardAt, weekAt } from "@/features/sign-in/weekLoop";
import { createWeekScene } from "@/features/sign-in/weekScene";

jest.mock("@/features/sign-in/weekScene", () => ({ createWeekScene: jest.fn() }));

const gl = { drawingBufferWidth: 1179, drawingBufferHeight: 780, endFrameEXP: jest.fn() };
const mockGL = ExpoGL as unknown as {
  __createContext: (gl: unknown) => Promise<void> | undefined;
  GLView: { destroyContextAsync: jest.Mock };
};
const create = createWeekScene as jest.Mock;
let scene: { draw: jest.Mock; resize: jest.Mock; dispose: jest.Mock };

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
  scene = { draw: jest.fn(), resize: jest.fn(), dispose: jest.fn() };
  create.mockReset();
  create.mockReturnValue(scene);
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

  it("draws the composed frame first, swaps in the 3D bell, then runs the loop", async () => {
    render(<LiveWelcomePicture />);
    await contextArrives();
    expect(create).toHaveBeenCalledTimes(1);
    expect(scene.draw).toHaveBeenNthCalledWith(1, WEEK_CALM, weekAt(WEEK_CALM));
    expect(screen.getByTestId("sign-in-bell-3d")).toBeOnTheScreen();
    await aFewFrames();
    expect(scene.draw.mock.calls.length).toBeGreaterThan(1);
  });

  it("under Reduce Motion holds that one composed frame: no loop, every card in place", async () => {
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    render(<LiveWelcomePicture />);
    await contextArrives();
    await aFewFrames();
    expect(scene.draw).toHaveBeenCalledTimes(1);
    expect(scene.draw).toHaveBeenCalledWith(WEEK_CALM, weekAt(WEEK_CALM));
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
