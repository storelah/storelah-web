// Every drawer with a grab handle closes on a swipe down (round 93, AUDIT #1; features/setup/Drawer.tsx DrawerShell,
// ui/FloatCard.tsx useSwipeDown): from its top (the grabber and the title's row), past 30% of its height or on a flick;
// a shorter, slower one springs back. A held sheet refuses it, as it refuses the dimmed page.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { Drawer, DrawerShell } from "@/features/setup/Drawer";
import { DRAWER_SWIPE } from "@/ui/FloatCard";

const metrics = { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 59, bottom: 34, left: 0, right: 0 } };

function draw(onClose: () => void, held = false) {
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <DrawerShell onClose={onClose} held={held} testID="day">
        <Drawer title="Wednesday" onClose={onClose} testID="day-drawer">
          <Text>Call Mum</Text>
        </Drawer>
      </DrawerShell>
    </SafeAreaProvider>,
  );
  act(() =>
    fireEvent(screen.getByTestId("day"), "layout", {
      nativeEvent: { layout: { x: 0, y: 352, width: 393, height: 500 } },
    }),
  );
}

const swipe = (to: number, velocityY = 0) =>
  act(async () =>
    fireGestureHandler(getByGestureTestId("day-sheet-swipe"), [
      { state: State.BEGAN, translationY: 0 },
      { state: State.ACTIVE, translationY: to / 2 },
      { state: State.ACTIVE, translationY: to },
      { state: State.END, translationY: to, velocityY },
    ]),
  );

it("closes past 30% of its height, springs back from less, and starts only from its top", async () => {
  const onClose = jest.fn();
  draw(onClose);
  expect(getByGestureTestId("day-sheet-swipe").config).toMatchObject({
    enabled: true,
    hitSlop: { top: 0, height: DRAWER_SWIPE.reach },
  });
  await swipe(500 * 0.3 - 10);
  expect(onClose).not.toHaveBeenCalled();
  await swipe(500 * 0.3 + 10);
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
});

it("closes on a flick down, however short", async () => {
  const onClose = jest.fn();
  draw(onClose);
  await swipe(40, DRAWER_SWIPE.flick + 200);
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
});

it("refuses the swipe while held, as the dimmed page does", () => {
  draw(jest.fn(), true);
  expect(getByGestureTestId("day-sheet-swipe").config.enabled).toBe(false);
});
