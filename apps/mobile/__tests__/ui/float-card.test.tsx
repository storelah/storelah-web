// A row's preview floats (ui/FloatCard.tsx, ui/last-press.ts; the Templates board's round 46b `.sv-card`, svGrow): a
// card that grows out of the row that was pressed, sits 43 pt above the screen's middle with 16 pt side margins and a
// 20 pt radius, rises above the keyboard while it's up, and closes on a swipe down past 70 pt.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { GestureDetector, State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import { useEffect } from "react";
import { Dimensions, Keyboard, ScrollView, StyleSheet, Text, type KeyboardEvent } from "react-native";

import { FLOAT_CARD, FloatCard, growFrom, useFloatCard } from "@/ui/FloatCard";
import { notePress, PRESS_FRESH_MS, takePress } from "@/ui/last-press";

describe("the last press", () => {
  const row = { x: 20, y: 600, width: 353, height: 70 };

  it("is taken once, by the card it opens", () => {
    notePress(row, 1000);
    expect(takePress(1100)).toEqual(row);
    expect(takePress(1100)).toBeNull();
  });

  it("is not a stale one, nor a small button's", () => {
    notePress(row, 1000);
    expect(takePress(1000 + PRESS_FRESH_MS + 1)).toBeNull();
    notePress({ ...row, width: 32 }, 1000);
    expect(takePress(1001)).toBeNull();
  });
});

describe("where the card grows from", () => {
  const card = { x: 16, y: 280, width: 361, height: 210 };

  it("starts on the pressed row's rect: moved to it and scaled to its size", () => {
    expect(growFrom(card, { x: 20, y: 600, width: 353, height: 70 })).toEqual({
      dx: 4,
      dy: 320,
      sx: 353 / 361,
      sy: 70 / 210,
      opacity: 0.55,
    });
    // A hairline of a row is never squashed past 8% of the card.
    expect(growFrom(card, { x: 20, y: 600, width: 353, height: 1 }).sy).toBe(0.08);
  });

  it("with no row, starts a little smaller and lower, unseen", () => {
    expect(growFrom(card, null)).toEqual({ dx: 361 * 0.04, dy: 210 * 0.06, sx: 0.92, sy: 0.92, opacity: 0 });
  });
});

describe("the card", () => {
  function Inside() {
    return <Text>{useFloatCard() ? "floating" : "in a drawer"}</Text>;
  }

  it("sits in the room the board gives it, and tells what's in it that it floats", () => {
    expect(FLOAT_CARD).toMatchObject({
      side: 16,
      top: 64,
      bottom: 150,
      radius: 20,
      growMs: 260,
      fadeMs: 160,
      close: 70,
    });
    // 64 clear above and 150 under: its centre 43 above the screen's middle.
    expect((FLOAT_CARD.bottom - FLOAT_CARD.top) / 2).toBe(43);
    render(
      <FloatCard onClose={jest.fn()} testID="card">
        <Inside />
      </FloatCard>,
    );
    expect(screen.getByText("floating")).toBeOnTheScreen();
    expect(StyleSheet.flatten(screen.getByTestId("card").props.style)).toMatchObject({
      borderRadius: 20,
      maxHeight: "100%",
      transformOrigin: "left top",
    });
    render(<Inside />);
    expect(screen.getByText("in a drawer")).toBeOnTheScreen();
  });

  it("keeps 16 clear above a shown keyboard, so what it holds under its scroll stays in reach, and rests again once down", () => {
    const listeners = new Map<string, (e: KeyboardEvent) => void>();
    jest.spyOn(Keyboard, "addListener").mockImplementation(((event: string, cb: (e: KeyboardEvent) => void) => {
      listeners.set(event, cb);
      return { remove: jest.fn() };
    }) as unknown as typeof Keyboard.addListener);
    render(
      <FloatCard onClose={jest.fn()} testID="card">
        <Text>Call Mum</Text>
      </FloatCard>,
    );
    const room = () => StyleSheet.flatten(screen.getByTestId("card-frame").props.style).paddingBottom;
    expect(room()).toBe(FLOAT_CARD.bottom);
    // iOS says where the keyboard is going, ahead of it (KeyboardAvoidingView's event): 336 up from the screen's foot.
    const screenHeight = Dimensions.get("window").height;
    const move = (height: number) =>
      act(() =>
        listeners.get("keyboardWillChangeFrame")?.({
          duration: 250,
          easing: "keyboard",
          endCoordinates: { screenX: 0, screenY: screenHeight - height, width: 402, height },
        } as KeyboardEvent),
      );
    move(336);
    expect(room()).toBe(336 + FLOAT_CARD.overKeyboard);
    // A short keyboard (a hardware one's bar) leaves the card where it rests.
    move(44);
    expect(room()).toBe(FLOAT_CARD.bottom);
    move(0);
    expect(room()).toBe(FLOAT_CARD.bottom);
    jest.restoreAllMocks();
  });

  it("closes on a swipe down past 70 pt, and comes back from a shorter one", async () => {
    const onClose = jest.fn();
    render(
      <FloatCard onClose={onClose} testID="card">
        <Text>Call Mum</Text>
      </FloatCard>,
    );
    act(() =>
      fireEvent(screen.getByTestId("card"), "layout", {
        nativeEvent: { layout: { x: 16, y: 280, width: 361, height: 210 } },
      }),
    );
    const swipe = (to: number) =>
      act(async () =>
        fireGestureHandler(getByGestureTestId("card-swipe"), [
          { state: State.BEGAN, translationY: 0 },
          { state: State.ACTIVE, translationY: to / 2 },
          { state: State.ACTIVE, translationY: to },
          { state: State.END, translationY: to },
        ]),
      );
    await swipe(40);
    expect(onClose).not.toHaveBeenCalled();
    await swipe(90);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("lets what scrolls inside keep its own drags: the swipe is recognised alongside the scroll, not instead of it", () => {
    function Scrolling() {
      const card = useFloatCard();
      return card ? (
        <GestureDetector gesture={card.scroll}>
          <ScrollView>
            <Text>Call Mum</Text>
          </ScrollView>
        </GestureDetector>
      ) : null;
    }
    render(
      <FloatCard onClose={jest.fn()} testID="card">
        <Scrolling />
      </FloatCard>,
    );
    const scroll = getByGestureTestId("card-scroll");
    expect(scroll.handlerName).toBe("NativeViewGestureHandler");
    expect(getByGestureTestId("card-swipe").config.simultaneousWith).toContain(scroll);
  });

  it("moves only when the swipe began with what's inside at its top", async () => {
    const onClose = jest.fn();
    // What's inside has been scrolled 120 down.
    function Scrolled() {
      const card = useFloatCard();
      useEffect(() => card?.scrollY.set(120), [card]);
      return <Text>Call Mum</Text>;
    }
    render(
      <FloatCard onClose={onClose} testID="card">
        <Scrolled />
      </FloatCard>,
    );
    act(() =>
      fireEvent(screen.getByTestId("card"), "layout", {
        nativeEvent: { layout: { x: 16, y: 280, width: 361, height: 210 } },
      }),
    );
    await act(async () =>
      fireGestureHandler(getByGestureTestId("card-swipe"), [
        { state: State.BEGAN, translationY: 0 },
        { state: State.ACTIVE, translationY: 60 },
        { state: State.ACTIVE, translationY: 120 },
        { state: State.END, translationY: 120 },
      ]),
    );
    expect(onClose).not.toHaveBeenCalled();
  });
});
