import { fireEvent, render, screen, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { DATE_POPUP, DatePopup, dayCellLabel } from "@/ui/DatePopup";
import { COLORS, DAY_FAINT } from "@/ui/tokens";

const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

describe("DatePopup (board v120 round 93, one Pick a day)", () => {
  it("is a centred month in the alert's frame, its month the title in 600 17/22", () => {
    render(<DatePopup value={null} today="2026-11-24" onPick={() => {}} onClose={() => {}} />);
    expect(style("date-popup")).toMatchObject({ width: DATE_POPUP.width, borderRadius: 28 });
    expect(screen.getByText("November 2026")).toHaveStyle({ fontSize: 17, lineHeight: 22 });
    expect(screen.getByRole("header", { name: "November 2026" })).toBeOnTheScreen();
  });

  it("lays a month out in weeks of exactly 7, Monday to Sunday, never a wrapped share of the width", () => {
    // Round 93's simulator check: cells of `${100 / 7}%` in a wrapping row added up past the row, so the 7th wrapped and
    // every week drew 6 days with each date under the wrong weekday.
    render(<DatePopup value={null} today="2026-12-06" onPick={() => {}} onClose={() => {}} />);
    const weeks = screen.getAllByTestId(/^date-popup-week-\d$/);
    // December 2026 starts on a Tuesday and ends on a Thursday: 5 whole weeks.
    expect(weeks).toHaveLength(5);
    for (const week of weeks) {
      expect(week.children).toHaveLength(7);
      expect(StyleSheet.flatten(week.props.style)).toMatchObject({ flexDirection: "row" });
      expect(StyleSheet.flatten(week.props.style).flexWrap).toBeUndefined();
    }
    // Monday 30 November is a blank; Tuesday 1 to Sunday 6 December fill the rest, so Sunday is the last column, and
    // Monday 7 starts the next week.
    const days = (w: number) =>
      within(weeks[w])
        .getAllByTestId(/^date-popup-\d{4}-\d{2}-\d{2}$/)
        .map((d) => d.props.testID);
    expect(days(0)).toEqual(["01", "02", "03", "04", "05", "06"].map((d) => `date-popup-2026-12-${d}`));
    expect(days(1)[0]).toBe("date-popup-2026-12-07");
    expect(days(4)).toEqual(["28", "29", "30", "31"].map((d) => `date-popup-2026-12-${d}`));
    expect(style("date-popup-2026-12-06").width).toBeUndefined();
  });

  it("underlines today's number in 600 and puts the day set on the soft grey disc, no blue", () => {
    render(<DatePopup value="2026-11-26" today="2026-11-24" onPick={() => {}} onClose={() => {}} />);
    expect(screen.getByTestId("date-popup-today")).toBeOnTheScreen();
    expect(screen.getByText("24")).toHaveStyle({ fontFamily: "Geist-SemiBold", color: COLORS.ink });
    expect(style("date-popup-picked")).toMatchObject({ backgroundColor: COLORS.surface });
    expect(screen.getByText("26")).toHaveStyle({ color: COLORS.ink });
    expect(screen.getByTestId("date-popup-2026-11-26")).toBeSelected();
    expect(screen.getByTestId("date-popup-2026-11-24")).not.toBeSelected();
  });

  it("picks a day on a tap; days outside min and max are faint and take no tap", () => {
    const onPick = jest.fn();
    render(
      <DatePopup
        value={null}
        today="2026-11-24"
        min="2026-11-24"
        max="2026-11-28"
        onPick={onPick}
        onClose={() => {}}
      />,
    );
    expect(screen.getByTestId("date-popup-2026-11-20")).toBeDisabled();
    expect(screen.getByText("20")).toHaveStyle({ color: DAY_FAINT.light });
    fireEvent.press(screen.getByTestId("date-popup-2026-11-20"));
    fireEvent.press(screen.getByTestId("date-popup-2026-11-29"));
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.press(screen.getByTestId("date-popup-2026-11-26"));
    expect(onPick).toHaveBeenCalledWith("2026-11-26");
    // min and max are in this month: no other month to go to.
    expect(screen.getByRole("button", { name: "Earlier month" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Later month" })).toBeDisabled();
  });

  it("opens on the day set's month and steps between the months it reaches", () => {
    render(
      <DatePopup
        value="2026-10-02"
        today="2026-11-24"
        first="2026-10-02"
        last="2026-11-24"
        onPick={() => {}}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText("October 2026")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Earlier month" })).toBeDisabled();
    fireEvent.press(screen.getByRole("button", { name: "Later month" }));
    expect(screen.getByText("November 2026")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Later month" })).toBeDisabled();
  });

  it("steps any month with no limits", () => {
    render(<DatePopup value={null} today="2026-12-31" onPick={() => {}} onClose={() => {}} />);
    fireEvent.press(screen.getByRole("button", { name: "Later month" }));
    expect(screen.getByText("January 2027")).toBeOnTheScreen();
  });

  it("dots the days with something on them and says so", () => {
    render(
      <DatePopup
        value={null}
        today="2026-11-24"
        dots={["2026-11-24", "2026-11-26"]}
        dotSays="has notifications"
        onPick={() => {}}
        onClose={() => {}}
      />,
    );
    expect(screen.getByTestId("date-popup-dot-2026-11-26")).toBeOnTheScreen();
    expect(screen.queryByTestId("date-popup-dot-2026-11-25")).toBeNull();
    expect(screen.getByLabelText("Tuesday 24 November, today, has notifications")).toBeOnTheScreen();
    expect(dayCellLabel("2026-11-26", { dot: "has notifications" })).toBe("Thursday 26 November, has notifications");
  });

  it("closes on Close and on the dimmed page, with nothing picked", () => {
    const onClose = jest.fn();
    const onPick = jest.fn();
    render(<DatePopup value={null} today="2026-11-24" onPick={onPick} onClose={onClose} />);
    fireEvent.press(screen.getByTestId("date-popup-close"));
    // The card is modal to VoiceOver (Close is its way out); the dimmed page is for a finger.
    fireEvent.press(screen.getByTestId("date-popup-scrim", { includeHiddenElements: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onPick).not.toHaveBeenCalled();
  });
});
