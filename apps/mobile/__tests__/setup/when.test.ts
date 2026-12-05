// What a form's When says (R44 §5): "No date", "Tue, 24 Nov" or "Tue, 24 Nov, 8:00 pm", and the month its compact
// calendar draws, Monday first.
import { whenDay, whenTime, whenWords } from "@/features/setup/when";

const TODAY = "2026-11-24";

test("When reads No date, the day, or the day and its time", () => {
  expect(whenWords(null, null, TODAY)).toBe("No date");
  expect(whenWords("2026-11-24", null, TODAY)).toBe("Tue, 24 Nov");
  expect(whenWords("2026-11-24", "20:00", TODAY)).toBe("Tue, 24 Nov, 8:00 pm");
  expect(whenWords("2026-11-25", "09:05", TODAY)).toBe("Wed, 25 Nov, 9:05 am");
  // A time with no day is today's, as a save files it.
  expect(whenWords(null, "12:30", TODAY)).toBe("Tue, 24 Nov, 12:30 pm");
});

test("a day in another year says its year", () => {
  expect(whenDay("2027-01-04", TODAY)).toBe("Mon, 4 Jan 2027");
  expect(whenDay("2026-01-04", TODAY)).toBe("Sun, 4 Jan");
});

test("times read on a 12-hour clock", () => {
  expect(whenTime("00:00")).toBe("12:00 am");
  expect(whenTime("12:00")).toBe("12:00 pm");
  expect(whenTime("23:55")).toBe("11:55 pm");
});
