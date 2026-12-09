// A changed value rolls only what changed (`poc.html` round 94, r94RollHTML / r94Roll; ui/RollText.tsx): which places
// roll and in what order, a new leading digit growing in, words rolling as a whole, the plain words once it has slid,
// and under Reduce Motion the value just changing.
import { act, render, screen, within } from "@testing-library/react-native";
import * as Reanimated from "react-native-reanimated";

import { ROLL } from "@/ui/motion";
import { RollText, rollMs, rollParts } from "@/ui/RollText";

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe("rollParts (r94RollHTML)", () => {
  it("rolls only the digits that differ, lined up from the right, 50 ms apart from the right", () => {
    expect(rollParts("RM 12.50", "RM 13.75")).toEqual([
      { kind: "same", text: "RM 1" },
      { kind: "roll", from: "2", to: "3", delay: 2 * ROLL.stagger },
      { kind: "same", text: "." },
      { kind: "roll", from: "5", to: "7", delay: ROLL.stagger },
      { kind: "roll", from: "0", to: "5", delay: 0 },
    ]);
  });

  it("grows a new leading digit in from no width, and lets go of one only the old value had", () => {
    expect(rollParts("RM 9.50", "RM 10.50")).toEqual([
      { kind: "same", text: "RM " },
      { kind: "roll", from: null, to: "1", delay: ROLL.stagger },
      { kind: "roll", from: "9", to: "0", delay: 0 },
      { kind: "same", text: ".50" },
    ]);
    expect(rollParts("RM 10.50", "RM 9.50")).toEqual([
      { kind: "same", text: "RM " },
      { kind: "roll", from: "0", to: "9", delay: 0 },
      { kind: "same", text: ".50" },
    ]);
  });

  it("keeps the spaces between words (the board's padding dropped them)", () => {
    expect(rollParts("Due 12 Nov, 8 pm", "Due 12 Nov, 9 pm")).toEqual([
      { kind: "same", text: "Due 12 Nov, " },
      { kind: "roll", from: "8", to: "9", delay: 0 },
      { kind: "same", text: " pm" },
    ]);
  });

  it("rolls words with no digits as a whole, and nothing when nothing changed", () => {
    expect(rollParts("Food", "Transport")).toEqual([{ kind: "roll", from: "Food", to: "Transport", delay: 0 }]);
    expect(rollParts("Normal", "High")).toEqual([{ kind: "roll", from: "Normal", to: "High", delay: 0 }]);
    expect(rollParts("RM 5", "RM 5")).toEqual([{ kind: "same", text: "RM 5" }]);
  });

  it("takes 420 ms, 50 more for each place after the first, then settles (r94Roll's timer)", () => {
    expect(rollMs(rollParts("Food", "Transport"))).toBe(ROLL.ms + ROLL.settle);
    expect(rollMs(rollParts("RM 12.50", "RM 13.75"))).toBe(ROLL.ms + 2 * ROLL.stagger + ROLL.settle);
  });
});

describe("RollText", () => {
  it("rolls from what it read before, once per change, then is plain words again", () => {
    jest.useFakeTimers();
    const { rerender } = render(<RollText value="RM 15.00" from="RM 12.00" rollKey={1} testID="amount" />);
    const rolling = screen.getByTestId("amount");
    // Read as one value, its new words; the old digit is there for the eye only.
    expect(rolling.props.accessibilityLabel).toBe("RM 15.00");
    expect(within(rolling).getByText("RM 1")).toBeTruthy();
    expect(within(rolling).getByText("5")).toBeTruthy();
    expect(within(rolling).getByText(".00")).toBeTruthy();
    expect(within(rolling).getByText("2", { includeHiddenElements: true })).toBeTruthy();
    expect(within(rolling).queryByText("2")).toBeNull();
    act(() => jest.advanceTimersByTime(ROLL.ms + ROLL.settle));
    expect(screen.getByTestId("amount")).toHaveTextContent("RM 15.00", { exact: true });
    expect(screen.getByTestId("amount").props.accessibilityLabel).toBeUndefined();
    // Drawn again for the same change: it doesn't roll twice.
    rerender(<RollText value="RM 15.00" from="RM 12.00" rollKey={1} testID="amount" />);
    expect(screen.getByText("RM 15.00")).toBeTruthy();
  });

  it("with follow, rolls whenever its value changes (a poster's figure)", () => {
    jest.useFakeTimers();
    const { rerender } = render(<RollText value="RM 9.50" follow testID="figure" />);
    expect(screen.getByText("RM 9.50")).toBeTruthy();
    rerender(<RollText value="RM 21.50" follow testID="figure" />);
    const rolling = screen.getByTestId("figure");
    expect(rolling.props.accessibilityLabel).toBe("RM 21.50");
    expect(within(rolling).getByText("2")).toBeTruthy();
    expect(within(rolling).getByText("1")).toBeTruthy();
    expect(within(rolling).getByText("9", { includeHiddenElements: true })).toBeTruthy();
    act(() => jest.advanceTimersByTime(ROLL.ms + ROLL.stagger + ROLL.settle));
    expect(screen.getByText("RM 21.50")).toBeTruthy();
  });

  it("keeps its leading words out of the roll (View info's label)", () => {
    render(<RollText lead="Priority: " value="High" from="Normal" rollKey={1} testID="line" />);
    const rolling = screen.getByTestId("line");
    expect(rolling.props.accessibilityLabel).toBe("Priority: High");
    expect(within(rolling).getByText("Priority:")).toBeTruthy();
    expect(within(rolling).getByText("High")).toBeTruthy();
  });

  it("under Reduce Motion the value just changes", () => {
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    const { rerender } = render(<RollText value="RM 15.00" from="RM 12.00" rollKey={1} testID="amount" />);
    expect(screen.getByText("RM 15.00")).toBeTruthy();
    expect(screen.queryByText("2", { includeHiddenElements: true })).toBeNull();
    rerender(<RollText value="RM 15.00" follow testID="amount" />);
    rerender(<RollText value="RM 16.00" follow testID="amount" />);
    expect(screen.getByText("RM 16.00")).toBeTruthy();
  });
});
