// The undo ring (features/shell/UndoRing.tsx; board v113, round 88, `.undo-ring`): every Undo in the app, a 44 round
// button at the bottom left level with the dock, on the dock's glass with undo-2 and an ink ring that fills over the
// window. A tap undoes; the window ends it; a newer offer replaces it; VoiceOver hears it once; Reduce Motion draws the
// ring whole.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as ReactNative from "react-native";
import { StyleSheet } from "react-native";
import * as Reanimated from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Circle } from "react-native-svg";

import { FlowToast, useFlowToast } from "../../src/features/numbers/FlowToast";
import { UNDO_MS, UndoRing, useUndo } from "../../src/features/shell/UndoRing";
import { setAppearance } from "../../src/ui/appearance";
import { DOCK, UNDO_RING } from "../../src/ui/tokens";

// A phone with a home indicator: the dock's foot 16 up, its middle 48 up.
const METRICS = { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 59, bottom: 34, left: 0, right: 0 } };
const draw = (ui: React.ReactElement) => render(<SafeAreaProvider initialMetrics={METRICS}>{ui}</SafeAreaProvider>);
const place = () => StyleSheet.flatten(screen.getByTestId("undo-ring-place").props.style);
const ring = () => screen.getByTestId("undo-ring");
/** The ring's circle as drawn (its props before react-native-svg turns them native). */
const fill = () => screen.UNSAFE_getByType(Circle).props;

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  act(() => useUndo.setState({ offer: null, told: false }));
  act(() => useFlowToast.getState().clear());
  act(() => setAppearance("system"));
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("the undo ring", () => {
  it("is nothing until an Undo is offered, then a 44 round button 16 from the left, its middle level with the dock's", () => {
    draw(<UndoRing />);
    expect(screen.queryByTestId("undo-ring")).toBeNull();
    act(() => useUndo.getState().offerUndo("Done", jest.fn()));
    expect(place()).toMatchObject({ position: "absolute", left: 16, bottom: 26 });
    expect(StyleSheet.flatten(ring().props.style)).toMatchObject({ width: 44, height: 44, borderRadius: 22 });
    // The dock's own glass, round.
    expect(screen.getByTestId("undo-ring-glass")).toBeOnTheScreen();
    expect(StyleSheet.flatten(screen.getByTestId("undo-ring-glass").props.style)).toMatchObject({ borderRadius: 22 });
    expect(UNDO_RING).toMatchObject({ size: 44, glyph: 20, stroke: 1.75, ring: 2.5, fadeMs: 200 });
  });

  it("stands 16 above the safe area where no dock is, and 16 above a bar that stands there instead", () => {
    const { rerender } = draw(<UndoRing above={0} />);
    act(() => useUndo.getState().offerUndo("Done", jest.fn()));
    expect(place().bottom).toBe(34 + 16);
    rerender(
      <SafeAreaProvider initialMetrics={METRICS}>
        <UndoRing above={98} />
      </SafeAreaProvider>,
    );
    expect(place().bottom).toBe(98 + 16);
  });

  it.each(["light", "dark"] as const)("draws its ring in the dock's ink in %s", (scheme) => {
    act(() => setAppearance(scheme));
    draw(<UndoRing />);
    act(() => useUndo.getState().offerUndo("Done", jest.fn()));
    expect(fill().stroke).toBe(DOCK[scheme].on);
    expect(fill().strokeWidth).toBe(2.5);
  });

  it("says what it takes back: Undo Done, and is heard once as Done. Undo available.", () => {
    const announce = jest.spyOn(ReactNative.AccessibilityInfo, "announceForAccessibility").mockImplementation(() => {});
    announce.mockClear();
    draw(
      <>
        <UndoRing />
        <UndoRing announce={false} />
        <UndoRing />
      </>,
    );
    act(() => useUndo.getState().offerUndo("Changed", jest.fn()));
    expect(screen.getAllByRole("button", { name: "Undo Changed" })).toHaveLength(3);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith("Changed. Undo available.");
  });

  it("a tap undoes and the ring goes", () => {
    const undo = jest.fn();
    draw(<UndoRing />);
    act(() => useUndo.getState().offerUndo("Done", undo));
    act(() => fireEvent.press(ring()));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("undo-ring")).toBeNull();
  });

  it("goes once the window ends, and the change stands", () => {
    const undo = jest.fn();
    draw(<UndoRing />);
    act(() => useUndo.getState().offerUndo("Done", undo));
    act(() => jest.advanceTimersByTime(UNDO_MS - 1));
    expect(ring()).toBeOnTheScreen();
    act(() => jest.advanceTimersByTime(1));
    expect(screen.queryByTestId("undo-ring")).toBeNull();
    expect(undo).not.toHaveBeenCalled();
    expect(UNDO_MS).toBe(4000);
  });

  it("a newer Undo replaces the older, whose change stands, and gets its own whole window", () => {
    const first = jest.fn();
    const second = jest.fn();
    draw(<UndoRing />);
    act(() => useUndo.getState().offerUndo("Done", first));
    act(() => jest.advanceTimersByTime(3000));
    act(() => useUndo.getState().offerUndo("Deleted", second));
    expect(screen.getByRole("button", { name: "Undo Deleted" })).toBeOnTheScreen();
    act(() => jest.advanceTimersByTime(3000));
    expect(ring()).toBeOnTheScreen();
    act(() => fireEvent.press(ring()));
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it("goes when the change it would take back is refused, and only that change's", () => {
    const first = jest.fn();
    const second = jest.fn();
    draw(<UndoRing />);
    act(() => useUndo.getState().offerUndo("Done", first));
    act(() => useUndo.getState().offerUndo("Done", second));
    // The older one's refusal leaves the newer ring.
    act(() => useUndo.getState().withdraw(first));
    expect(ring()).toBeOnTheScreen();
    act(() => useUndo.getState().withdraw(second));
    expect(screen.queryByTestId("undo-ring")).toBeNull();
    expect(second).not.toHaveBeenCalled();
  });

  // Held at the window's start (the test's animations would jump to their end): empty at first, then whole.
  const atStart = () => jest.spyOn(Reanimated, "withTiming").mockImplementation((() => 0) as never);
  const offset = () => fill().animatedProps.strokeDashoffset;

  it("fills clockwise from 12 o'clock over the window, empty as it starts", () => {
    atStart();
    draw(<UndoRing />);
    act(() => useUndo.getState().offerUndo("Done", jest.fn()));
    expect(fill().rotation).toBe(-90);
    const length = 2 * Math.PI * ((44 - 2.5) / 2);
    expect(fill().r).toBe((44 - 2.5) / 2);
    expect(offset()).toBeCloseTo(length);
  });

  it("under Reduce Motion is drawn whole and still from the start", () => {
    atStart();
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    draw(<UndoRing />);
    act(() => useUndo.getState().offerUndo("Done", jest.fn()));
    expect(offset()).toBe(0);
  });
});

describe("the toast and the ring", () => {
  it("a page's FlowToast leaves the ring to the dock's layer, and a toast with no Undo stays a toast", () => {
    draw(<FlowToast />);
    act(() => useFlowToast.getState().say("Saved"));
    expect(screen.getByTestId("flow-toast")).toHaveTextContent("Saved");
    act(() => useUndo.getState().offerUndo("Done", jest.fn()));
    expect(screen.queryByTestId("undo-ring")).toBeNull();
  });

  it("a sheet's and a preview card's FlowToast draw it over their own layer, the sheet's above its foot", () => {
    draw(
      <>
        <FlowToast announce={false} ring={{ above: 0 }} />
        <FlowToast over ring={{}} />
      </>,
    );
    act(() => useUndo.getState().offerUndo("Changed", jest.fn()));
    // The preview card's is shown; the sheet's steps aside under it, as its toast does.
    expect(screen.getAllByTestId("undo-ring")).toHaveLength(1);
    expect(place()).toMatchObject({ bottom: 26, zIndex: 1 });
  });
});
