// What a gesture's worklets capture must be copyable to the UI thread (react-native-worklets' createSerializable):
// primitives, functions, arrays and plain objects, recursively. A class instance in a closure, such as a gesture handed
// in beside a shared value, throws "[Worklets] Cannot copy value of type `NativeGesture`" the moment the gesture is
// attached: round 93's simulator check, every row's preview card (FloatCard) failing to render. Jest's Reanimated mock
// never copies a closure, so this walks what the worklets plugin captured (`__closure`) by the same rules.
import { render } from "@testing-library/react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import { Text, View } from "react-native";
import { useSharedValue } from "react-native-reanimated";

import { TemplateGrid } from "@/renderer/blocks/TemplateGrid";
import { FloatCard, useSwipeDown } from "@/ui/FloatCard";

type Worklet = { __closure?: Record<string, unknown> };

/** Where in `value` worklets would refuse to copy, as paths ("onBegin.inside.scroll: NativeGesture"). */
function uncopyable(value: unknown, path: string, seen = new Set<unknown>()): string[] {
  if (value === null || (typeof value !== "object" && typeof value !== "function") || seen.has(value)) return [];
  seen.add(value);
  if (typeof value === "function") {
    // A worklet is copied with its closure; any other function is called back on the JS thread.
    const closure = (value as Worklet).__closure;
    return closure ? uncopyable(closure, path, seen) : [];
  }
  if (Array.isArray(value)) return value.flatMap((v, i) => uncopyable(v, `${path}[${i}]`, seen));
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) {
    return Object.entries(value).flatMap(([k, v]) => uncopyable(v, `${path}.${k}`, seen));
  }
  if (
    value instanceof Set ||
    value instanceof Map ||
    value instanceof RegExp ||
    value instanceof Error ||
    value instanceof ArrayBuffer ||
    ArrayBuffer.isView(value)
  )
    return [];
  return [`${path}: ${(value as { constructor?: { name?: string } }).constructor?.name ?? "unknown"}`];
}

/** Every worklet handler of the gesture with this test ID, and what in it can't be copied. */
function gestureUncopyable(testID: string): string[] {
  const { handlers } = getByGestureTestId(testID) as unknown as { handlers: Record<string, unknown> };
  const worklets = Object.entries(handlers).filter(([, h]) => typeof h === "function" && (h as Worklet).__closure);
  expect(worklets.length).toBeGreaterThan(0);
  return worklets.flatMap(([name, h]) => uncopyable(h, name));
}

describe("gesture worklets capture only what the UI thread can copy", () => {
  it("the preview card's swipe down (it runs alongside the card's scroll, a NativeGesture)", () => {
    render(
      <FloatCard onClose={jest.fn()} testID="card">
        <Text>Call Mum</Text>
      </FloatCard>,
    );
    expect(gestureUncopyable("card-swipe")).toEqual([]);
  });

  it("a drawer's swipe down", () => {
    function Drawer() {
      const height = useSharedValue(400);
      const { pan } = useSwipeDown({ testID: "drawer", enabled: true, onClose: jest.fn(), height, from: 72 });
      return (
        <GestureDetector gesture={pan}>
          <View />
        </GestureDetector>
      );
    }
    render(<Drawer />);
    expect(gestureUncopyable("drawer-swipe")).toEqual([]);
  });

  it("a Data table's row swipe and the head's sideways drag", () => {
    const { makeMutable } = jest.requireActual<typeof import("react-native-reanimated")>("react-native-reanimated");
    const row = { id: "s1", seq: 1, cells: ["Kopi", "3.50", "Food"], said: "Kopi", app: false };
    render(
      <TemplateGrid
        columns={["What", "Amount", "Category"].map((label) => ({ label, right: false, tick: false }))}
        rows={[row]}
        widths={[170, 160, 160]}
        scrollY={makeMutable(0)}
        topInset={0}
        swipe={{ word: "Delete", can: () => true, onPress: jest.fn() }}
        loading={false}
        empty={null}
        onRowPress={jest.fn()}
        testID="table"
      />,
    );
    expect(gestureUncopyable("table-swipe")).toEqual([]);
    expect(gestureUncopyable("table-head-drag")).toEqual([]);
  });
});
