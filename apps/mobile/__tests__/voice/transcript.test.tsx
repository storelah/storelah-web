// The Voice screen's transcript scrolls (web: overflow-y-auto) and follows the newest line: with more lines than fit,
// the last one is rendered inside a scroll box that scrolls to the end as lines arrive, unless the person has scrolled
// up to reread.
import { fireEvent, render, screen } from "@testing-library/react-native";
import { ScrollView } from "react-native";

import type { TranscriptLine } from "@storelah/shared/voice/session";

import { Transcript } from "@/features/voice/Transcript";

const lines = (n: number): TranscriptLine[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `you:${i}`,
    who: i % 2 === 0 ? "you" : "agent",
    text: `line ${i + 1}`,
    final: true,
  }));

const scroll = (y: number) => ({
  nativeEvent: {
    contentOffset: { x: 0, y },
    contentSize: { width: 350, height: 600 },
    layoutMeasurement: { width: 350, height: 240 },
  },
});

describe("Transcript", () => {
  let scrollToEnd: jest.SpyInstance;
  beforeEach(() => {
    scrollToEnd = jest.spyOn(ScrollView.prototype, "scrollToEnd").mockImplementation(() => {});
  });
  afterEach(() => scrollToEnd.mockRestore());

  it("renders every line, newest last, in a scroll box that follows the newest one", () => {
    const { rerender } = render(<Transcript lines={lines(14)} />);
    const box = screen.getByTestId("voice-transcript");
    expect(box.type).toBe("RCTScrollView");
    expect(box.props.nestedScrollEnabled).toBe(true);
    expect(box).toHaveTextContent(/^You\s+line 1Agent\s+line 2.*Agent\s+line 14$/);

    fireEvent(box, "contentSizeChange", 350, 600);
    expect(scrollToEnd).toHaveBeenCalledTimes(1);

    rerender(<Transcript lines={lines(15)} />);
    expect(screen.getByTestId("voice-transcript")).toHaveTextContent(/line 14You\s+line 15$/);
    fireEvent(screen.getByTestId("voice-transcript"), "contentSizeChange", 350, 640);
    expect(scrollToEnd).toHaveBeenCalledTimes(2);
  });

  it("stays put while the person scrolls up to reread, and follows again once back at the bottom", () => {
    render(<Transcript lines={lines(14)} />);
    const box = screen.getByTestId("voice-transcript");
    fireEvent.scroll(box, scroll(40));
    fireEvent(box, "contentSizeChange", 350, 640);
    expect(scrollToEnd).not.toHaveBeenCalled();

    fireEvent.scroll(box, scroll(360));
    fireEvent(box, "contentSizeChange", 350, 680);
    expect(scrollToEnd).toHaveBeenCalledTimes(1);
  });
});
