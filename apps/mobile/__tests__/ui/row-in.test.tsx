// A row coming in with no colour (`poc.html` round 94, r94RowIn / r94Find; ui/RowIn.tsx, store/row-in.ts): a new row
// opens into place, a found one rises in, once per save in each place; unmarked rows are drawn as they are; under Reduce
// Motion it is just there and the mark is spent there.
import { act, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import * as Reanimated from "react-native-reanimated";

import { findRows, openRows, useRowIn } from "@/store/row-in";
import { FIND, ROW_IN } from "@/ui/motion";
import { RowIn, useFindRise } from "@/ui/RowIn";

const row = (id: string, place: "data" | "recent" = "data") => (
  <RowIn id={id} place={place} height={48} testID={`in-${id}`}>
    <Text>{`row ${id}`}</Text>
  </RowIn>
);

beforeEach(() => useRowIn.setState({ marked: {} }));
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it("draws an unmarked row as it is, with nothing around it", () => {
  render(row("a"));
  expect(screen.getByText("row a")).toBeTruthy();
  expect(screen.queryByTestId("in-a")).toBeNull();
});

it("opens a new row into place: its height from 0, clipped, its words fading in from 8 lower; then it's plain", () => {
  jest.useFakeTimers();
  act(() => openRows(["a"]));
  render(row("a"));
  const box = screen.getByTestId("in-a");
  expect(box).toHaveStyle({ overflow: "hidden" });
  expect(screen.getByText("row a")).toBeTruthy();
  act(() => jest.advanceTimersByTime(ROW_IN.ms + 100));
  expect(screen.queryByTestId("in-a")).toBeNull();
  expect(screen.getByText("row a")).toBeTruthy();
  // Spent on Data; Recently added, drawn behind, still plays it once, and then the mark goes.
  expect(useRowIn.getState().marked.a?.spent).toEqual(["data"]);
  screen.unmount();
  render(row("a", "recent"));
  expect(screen.getByTestId("in-a")).toBeTruthy();
  act(() => jest.advanceTimersByTime(ROW_IN.ms + 100));
  expect(useRowIn.getState().marked).toEqual({});
});

it("raises a found row in, with no box of its own", () => {
  jest.useFakeTimers();
  act(() => findRows(["b"]));
  render(row("b"));
  expect(screen.getByTestId("in-b")).not.toHaveStyle({ overflow: "hidden" });
  expect(screen.getByText("row b")).toBeTruthy();
  act(() => jest.advanceTimersByTime(FIND.ms + 100));
  expect(screen.queryByTestId("in-b")).toBeNull();
});

it("under Reduce Motion the row is just there, and its mark is spent", () => {
  jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
  act(() => openRows(["c"]));
  render(row("c"));
  expect(screen.queryByTestId("in-c")).toBeNull();
  expect(screen.getByText("row c")).toBeTruthy();
  expect(useRowIn.getState().marked.c?.spent).toEqual(["data"]);
});

describe("useFindRise (Notifications' picked day, nSpotDay)", () => {
  function Found({ seq }: { seq: number | null }) {
    const rise = useFindRise(seq);
    return (
      <Reanimated.default.View style={rise}>
        <Text>day</Text>
      </Reanimated.default.View>
    );
  }
  const rises = (timing: jest.SpyInstance) =>
    timing.mock.calls.filter(([to, cfg]) => to === 1 && (cfg as { duration?: number })?.duration === FIND.ms).length;

  it("rises once for each pick, never at rest", () => {
    const timing = jest.spyOn(Reanimated, "withTiming");
    const { rerender } = render(<Found seq={null} />);
    expect(rises(timing)).toBe(0);
    rerender(<Found seq={1} />);
    expect(rises(timing)).toBe(1);
    rerender(<Found seq={1} />);
    expect(rises(timing)).toBe(1);
    rerender(<Found seq={2} />);
    expect(rises(timing)).toBe(2);
  });

  it("under Reduce Motion it is just there", () => {
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    const timing = jest.spyOn(Reanimated, "withTiming");
    render(<Found seq={3} />);
    expect(rises(timing)).toBe(0);
  });
});
