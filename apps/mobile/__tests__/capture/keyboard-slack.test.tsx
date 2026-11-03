// The held sheet with the keyboard up: the scroll a field needed while the sheet rested low is given back once the
// sheet has grown, so the question doesn't stay scrolled up under the grabber.
import { renderHook } from "@testing-library/react-native";
import { createRef } from "react";
import { Keyboard, TextInput, type ScrollView } from "react-native";

import { useKeyboardSlack } from "@/features/capture/held/useKeyboardSlack";

type Show = (e: { endCoordinates: { screenY: number } }) => void;

const KEYBOARD_TOP = 545;

function setup(fieldTop: number, fieldHeight = 44) {
  const scrollTo = jest.fn();
  const ref = createRef<ScrollView>() as { current: unknown };
  ref.current = { scrollTo };
  let show: Show = () => {};
  const remove = jest.fn();
  jest.spyOn(Keyboard, "addListener").mockImplementation(((_: string, cb: Show) => {
    show = cb;
    return { remove };
  }) as never);
  jest.spyOn(TextInput.State, "currentlyFocusedInput").mockReturnValue({
    measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => cb(0, fieldTop, 300, fieldHeight),
  } as never);
  const view = renderHook(() => useKeyboardSlack(ref as never));
  const scrolledTo = (y: number) => view.result.current({ nativeEvent: { contentOffset: { x: 0, y } } } as never);
  return { scrollTo, show: () => show({ endCoordinates: { screenY: KEYBOARD_TOP } }), scrolledTo, remove, view };
}

afterEach(() => jest.restoreAllMocks());

test("gives back the scroll a field no longer needs, down to the top", () => {
  const { scrollTo, show, scrolledTo } = setup(200);
  scrolledTo(26);
  show();
  expect(scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
});

test("keeps what the field still needs to clear the keyboard", () => {
  // Bottom at 501, 24 pt of air wanted above 545: 20 pt to spare of the 100 scrolled.
  const { scrollTo, show, scrolledTo } = setup(457);
  scrolledTo(100);
  show();
  expect(scrollTo).toHaveBeenCalledWith({ y: 80, animated: true });
});

test("leaves it alone when the field has no room to spare, or nothing is scrolled", () => {
  const low = setup(490);
  low.scrolledTo(100);
  low.show();
  expect(low.scrollTo).not.toHaveBeenCalled();
  low.view.unmount();

  const top = setup(200);
  top.show();
  expect(top.scrollTo).not.toHaveBeenCalled();
});

test("stops listening when it goes", () => {
  const { view, remove } = setup(200);
  view.unmount();
  expect(remove).toHaveBeenCalled();
});
