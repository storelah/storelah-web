// A preview's Expand away from the row's app (Home, Notifications) opens the app on Data, and the row's form opens there
// only once the page has landed, AFTER_LAND_MS after (round 93: the board's svExpand waits `pgSkLeft() + 120`; the
// simulator check saw the form open over Home still sliding out).
import { act, renderHook } from "@testing-library/react-native";

import { AFTER_LAND_MS, useExpand, useTakeExpanded } from "@/features/record/expand";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => "/notifications",
}));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test("the row's form waits for the page to land, then opens AFTER_LAND_MS later, once", () => {
  const close = jest.fn();
  const expand = renderHook(() =>
    useExpand({ slug: "todo", table: "personal", id: "r1", app: "To-do", edit: jest.fn(), close }),
  );
  expect(expand.result.current.label).toBe("Open in To-do");
  act(() => expand.result.current.go());
  expect(close).toHaveBeenCalled();
  expect(mockPush).toHaveBeenCalledWith("/apps/todo?view=data&table=personal&from=notifications");

  const open = jest.fn();
  const data = renderHook(({ landed }: { landed: boolean }) => useTakeExpanded("todo", "personal", open, landed), {
    initialProps: { landed: false },
  });
  // The page is still sliding in: nothing opens, however long.
  act(() => jest.advanceTimersByTime(2000));
  expect(open).not.toHaveBeenCalled();
  data.rerender({ landed: true });
  act(() => jest.advanceTimersByTime(AFTER_LAND_MS - 1));
  expect(open).not.toHaveBeenCalled();
  act(() => jest.advanceTimersByTime(1));
  expect(open).toHaveBeenCalledWith("r1");
  // Taken once: a later render opens nothing more.
  data.rerender({ landed: true });
  act(() => jest.advanceTimersByTime(1000));
  expect(open).toHaveBeenCalledTimes(1);
});

test("another table's Data leaves the row for its own", () => {
  const expand = renderHook(() =>
    useExpand({ slug: "todo", table: "work", id: "w1", app: "To-do", edit: jest.fn(), close: jest.fn() }),
  );
  act(() => expand.result.current.go());
  const other = jest.fn();
  renderHook(() => useTakeExpanded("todo", "personal", other, true));
  act(() => jest.advanceTimersByTime(1000));
  expect(other).not.toHaveBeenCalled();
  const own = jest.fn();
  renderHook(() => useTakeExpanded("todo", "work", own, true));
  act(() => jest.advanceTimersByTime(AFTER_LAND_MS));
  expect(own).toHaveBeenCalledWith("w1");
});
