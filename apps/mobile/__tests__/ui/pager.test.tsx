// The pager alone: it follows `index`, a person's swipe says so, what a caller set doesn't, and only the pages by the
// one on show draw in full.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { ScrollView, Text } from "react-native";

import { Pager } from "@/ui/Pager";

const WIDTH = 300;

function Fixture({ count = 5, start = 0, onSwipe }: { count?: number; start?: number; onSwipe?: (i: number) => void }) {
  const [index, setIndex] = useState(start);
  return (
    <>
      <Text testID="go-last" onPress={() => setIndex(count - 1)}>
        last
      </Text>
      <Pager
        testID="pager"
        count={count}
        index={index}
        onSwipe={(i) => {
          setIndex(i);
          onSwipe?.(i);
        }}
        renderPage={(at, { near }) => <Text>{near ? `page ${at}` : `far ${at}`}</Text>}
      />
    </>
  );
}

const lay = () =>
  fireEvent(screen.getByTestId("pager"), "layout", { nativeEvent: { layout: { width: WIDTH, height: 100 } } });
const offset = (x: number) => ({ nativeEvent: { contentOffset: { x, y: 0 } } });

test("draws the page on show before it knows its width, then the pages beside it", () => {
  render(<Fixture start={2} />);
  expect(screen.getByText("page 2")).toBeTruthy();
  expect(screen.queryByText("page 3")).toBeNull();
  lay();
  expect(screen.getByText("page 1")).toBeTruthy();
  expect(screen.getByText("page 3")).toBeTruthy();
  expect(screen.getByText("far 0")).toBeTruthy();
});

test("a swipe that lands on another page calls onSwipe, and one that comes back doesn't", () => {
  const onSwipe = jest.fn();
  render(<Fixture onSwipe={onSwipe} />);
  lay();
  const scroll = screen.getByTestId("pager-scroll");
  fireEvent(scroll, "scrollBeginDrag");
  fireEvent(scroll, "momentumScrollEnd", offset(WIDTH));
  expect(onSwipe).toHaveBeenCalledTimes(1);
  expect(onSwipe).toHaveBeenLastCalledWith(1);
  expect(screen.getByText("page 2")).toBeTruthy();

  fireEvent(scroll, "scrollBeginDrag");
  fireEvent(scroll, "momentumScrollEnd", offset(WIDTH));
  expect(onSwipe).toHaveBeenCalledTimes(1);
});

test("a lift with no speed, right on a page, still lands", () => {
  const onSwipe = jest.fn();
  render(<Fixture onSwipe={onSwipe} />);
  lay();
  const scroll = screen.getByTestId("pager-scroll");
  fireEvent(scroll, "scrollBeginDrag");
  fireEvent(scroll, "scrollEndDrag", offset(WIDTH));
  expect(onSwipe).toHaveBeenCalledWith(1);
});

test("a new index glides there and isn't taken for a swipe, drawing that page and the one it left", () => {
  jest.useFakeTimers();
  const scrollTo = jest
    .spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, "scrollTo")
    .mockImplementation(() => {});
  const onSwipe = jest.fn();
  render(<Fixture onSwipe={onSwipe} />);
  lay();
  fireEvent.press(screen.getByTestId("go-last"));
  expect(screen.getByText("page 4")).toBeTruthy();
  expect(screen.getByText("page 0")).toBeTruthy();
  expect(screen.getByText("far 2")).toBeTruthy();
  fireEvent(screen.getByTestId("pager-scroll"), "momentumScrollEnd", offset(WIDTH * 4));
  expect(onSwipe).not.toHaveBeenCalled();
  expect(screen.getByText("far 0")).toBeTruthy();
  act(() => {
    jest.runOnlyPendingTimers();
  });
  scrollTo.mockRestore();
  jest.useRealTimers();
});

test("with swipe off it can't be dragged", () => {
  render(<Pager testID="pager" count={2} index={0} swipe={false} renderPage={(at) => <Text>{`page ${at}`}</Text>} />);
  lay();
  expect(screen.getByTestId("pager-scroll").props.scrollEnabled).toBe(false);
});

test("an index changed before the first layout opens on that page", () => {
  render(<Fixture start={0} />);
  fireEvent.press(screen.getByTestId("go-last"));
  lay();
  expect(screen.getByTestId("pager-scroll").props.contentOffset).toEqual({ x: WIDTH * 4, y: 0 });
});

test("a glide's safety timer doesn't jump the page once a finger has taken it", () => {
  jest.useFakeTimers();
  const scrollTo = jest
    .spyOn(ScrollView.prototype as unknown as { scrollTo: () => void }, "scrollTo")
    .mockImplementation(() => {});
  render(<Fixture />);
  lay();
  fireEvent.press(screen.getByTestId("go-last"));
  scrollTo.mockClear();
  fireEvent(screen.getByTestId("pager-scroll"), "scrollBeginDrag");
  act(() => {
    jest.advanceTimersByTime(1000);
  });
  expect(scrollTo).not.toHaveBeenCalled();
  scrollTo.mockRestore();
  jest.useRealTimers();
});
