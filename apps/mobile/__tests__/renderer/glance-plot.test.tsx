import { fireEvent, render, screen } from "@testing-library/react-native";
import { Circle, Line } from "react-native-svg";

import { chartInk, REFERENCE_ON_DARK } from "@storelah/shared/theme/chart";

import { GLANCE_PACE } from "@/ui/tokens";

import { GLANCE_PLOT_HEIGHT, GlancePlot } from "@/renderer/charts/GlancePlot";

const props = {
  actual: [10, 40, 70, null],
  paceEnd: 100,
  top: 120,
  color: "#fff",
  labels: { first: "1", today: "3", last: "4" },
};

function paceStroke() {
  fireEvent(screen.getByTestId("glance-plot", { includeHiddenElements: true }), "layout", {
    nativeEvent: { layout: { width: 300, height: 56 } },
  });
  const lines = screen.UNSAFE_getAllByType(Line);
  // Two guides, then the even-pace line.
  return lines[2].props.stroke as string;
}

describe("GlancePlot's even-pace line", () => {
  it("takes the card's on-colour reference ink on a colour card", () => {
    render(<GlancePlot {...props} reference={chartInk(true).reference} />);
    const stroke = paceStroke();
    expect(stroke).toBe(chartInk(true).reference);
    expect(stroke).not.toBe(chartInk().reference);
    expect(stroke).not.toBe(REFERENCE_ON_DARK);
  });

  it("draws the sheet's pace grey on a plain card", () => {
    render(<GlancePlot {...props} />);
    expect(paceStroke()).toBe(GLANCE_PACE);
  });

  it("draws the compact plot: two 1 pt guides, the pace dashed 4 / 4 at 1.5 pt, and a 4 pt dot at today", () => {
    render(<GlancePlot {...props} paceDash={[5, 5]} />);
    paceStroke();
    const drawn = screen.UNSAFE_getAllByType(Line);
    expect(drawn).toHaveLength(3);
    expect(drawn[0].props.strokeWidth).toBe(1);
    expect(drawn[1].props.strokeWidth).toBe(1);
    expect(drawn[2].props).toMatchObject({ strokeWidth: 1.5, strokeDasharray: "4 4" });
    expect(screen.UNSAFE_getByType(Circle).props.r).toBe(2);
    expect(GLANCE_PLOT_HEIGHT).toBe(40);
  });
});
