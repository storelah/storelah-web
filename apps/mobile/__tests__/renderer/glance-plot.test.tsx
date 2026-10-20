import { fireEvent, render, screen } from "@testing-library/react-native";
import { Line } from "react-native-svg";

import { chartInk, REFERENCE_ON_DARK } from "@storelah/shared/theme/chart";

import { GlancePlot } from "@/renderer/charts/GlancePlot";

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

  it("keeps the light reference on a plain card", () => {
    render(<GlancePlot {...props} />);
    expect(paceStroke()).toBe(chartInk().reference);
  });
});
