// Which look Home's dock fade is in (features/shell/home-looks.ts): the blue with no app on show, as Home's own paper
// is then, and each app's own as Home pages through them, Expenses' cyan coming first.
import { BLUE_SHARES, lookIndexes, onlyLook, sharesAt } from "@/features/shell/home-looks";
import { BLUE_LOOK, EXPENSES_LOOK, lookOf, TODO_LOOK } from "@/ui/tokens";

describe("Home's looks behind the dock", () => {
  it("is the blue with no app on show, Home's paper then, not Expenses' cyan", () => {
    expect(lookOf(undefined)).toBe(BLUE_LOOK);
    expect(BLUE_SHARES).toEqual(onlyLook(BLUE_LOOK));
    expect(sharesAt(0, [])).toEqual(onlyLook(BLUE_LOOK));
    expect(sharesAt(0, [])).not.toEqual(onlyLook(EXPENSES_LOOK));
  });

  // (Between two pages it interpolates on the UI thread, which the Reanimated mock leaves out.)
  it("is an app's own look on its page, each look by its place", () => {
    expect(lookIndexes([EXPENSES_LOOK, TODO_LOOK, BLUE_LOOK])).toEqual([0, 1, 2]);
    expect(sharesAt(0, lookIndexes([TODO_LOOK]))).toEqual(onlyLook(TODO_LOOK));
    expect(sharesAt(0, lookIndexes([EXPENSES_LOOK]))).toEqual(onlyLook(EXPENSES_LOOK));
  });
});
