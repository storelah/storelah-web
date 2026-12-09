import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { DATE_POPUP, DatePopup, dayCellLabel } from "@/ui/DatePopup";
import { setAppearance } from "@/ui/appearance";
import { COLORS, DAY_FAINT, PICK_HEAT } from "@/ui/tokens";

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

  it("underlines today's number in 600 and puts the day set on the soft grey square, no blue", () => {
    render(<DatePopup value="2026-11-26" today="2026-11-24" onPick={() => {}} onClose={() => {}} />);
    expect(screen.getByTestId("date-popup-today")).toBeOnTheScreen();
    expect(screen.getByText("24")).toHaveStyle({ fontFamily: "Geist-SemiBold", color: COLORS.ink });
    // Round 97: each day a 38 pt rounded square (radius 10) centred in a 44 pt row.
    expect(style("date-popup-picked")).toMatchObject({
      backgroundColor: COLORS.surface,
      width: 38,
      height: 38,
      borderRadius: 10,
    });
    expect(style("date-popup-2026-11-26")).toMatchObject({
      height: 44,
      alignItems: "center",
      justifyContent: "center",
    });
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

  // Round 97 (founder: "heatmap or activities. light blue to darker light blue"): no dots; a day's square tinted by how
  // many reminders it holds, one to four or more, its number in the heat's ink; the day set keeps its grey.
  it.each(["light", "dark"] as const)("tints each day by how many reminders it holds, in %s", (scheme) => {
    act(() => setAppearance(scheme));
    const heat = PICK_HEAT[scheme];
    render(
      <DatePopup
        value="2026-11-28"
        today="2026-11-24"
        counts={{ "2026-11-24": 1, "2026-11-25": 2, "2026-11-26": 3, "2026-11-27": 7, "2026-11-28": 2 }}
        onPick={() => {}}
        onClose={() => {}}
      />,
    );
    expect(heat.steps).toEqual(
      scheme === "light" ? ["#e6f3ff", "#cce6ff", "#add8ff", "#8cc8ff"] : ["#2b3c4e", "#334d69", "#3a5f83", "#41709e"],
    );
    expect(heat.ink).toBe(scheme === "light" ? "#0a0a0a" : "#ffffff");
    (["24", "25", "26", "27"] as const).forEach((d, k) => {
      expect(style(`date-popup-heat-2026-11-${d}`)).toMatchObject({
        backgroundColor: heat.steps[k],
        width: 38,
        height: 38,
        borderRadius: 10,
      });
      expect(within(screen.getByTestId(`date-popup-2026-11-${d}`)).getByText(String(Number(d)))).toHaveStyle({
        color: heat.ink,
      });
    });
    expect(screen.queryByTestId("date-popup-heat-2026-11-23")).toBeNull();
    // The day set: its grey in place of the tint.
    expect(screen.queryByTestId("date-popup-heat-2026-11-28")).toBeNull();
    expect(screen.getByTestId("date-popup-picked")).toBeOnTheScreen();
    expect(screen.queryAllByTestId(/^date-popup-dot-/)).toHaveLength(0);
    expect(screen.getByLabelText("Tuesday 24 November, today, 1 reminder")).toBeOnTheScreen();
    expect(screen.getByLabelText("Friday 27 November, 7 reminders")).toBeOnTheScreen();
    expect(dayCellLabel("2026-11-26", { count: 3 })).toBe("Thursday 26 November, 3 reminders");
    expect(dayCellLabel("2026-11-23")).toBe("Monday 23 November");
    act(() => setAppearance("system"));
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
