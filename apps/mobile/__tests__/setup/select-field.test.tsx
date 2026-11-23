// A choice as one row (R44 §2): its label, the chosen value and an up-down chevron; a tap opens its pull-down to the
// row's right edge, a tick on the chosen. A row of several keeps the menu open and reads "Food, Transport", or
// "3 chosen" past two.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Keyboard, type EmitterSubscription } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { chosenWords, SelectField } from "@/features/setup/Drawer";
import { PICK_MENU_WIDTH, placeMenu } from "@/ui/Menu";
import { PortalScope } from "@/ui/Portal";
import { SPACE } from "@/ui/tokens";

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
type Native = { measureInWindow: jest.Mock };
type TestNode = { instance?: unknown; parent: TestNode | null };
/** The mocked native view behind a test ID (as ui/menu.test.tsx finds it). */
function nativeView(testID: string): Native {
  let el: TestNode | null = screen.getByTestId(testID, { includeHiddenElements: true }) as unknown as TestNode;
  while (el && typeof (el.instance as Partial<Native> | null)?.measureInWindow !== "function") el = el.parent;
  if (!el) throw new Error(`no native view for ${testID}`);
  return el.instance as Native;
}

const CATEGORIES = [
  { value: "food", label: "Food" },
  { value: "transport", label: "Transport" },
  { value: "shopping", label: "Shopping" },
];

function One() {
  const [value, setValue] = useState("food");
  return <SelectField label="Category" options={CATEGORIES} value={value} onChange={setValue} testID="cat" />;
}

function Many() {
  const [value, setValue] = useState<string[]>(["food"]);
  return <SelectField multiple label="Category" options={CATEGORIES} value={value} onChange={setValue} testID="cat" />;
}

const draw = (ui: React.ReactElement) =>
  render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <PortalScope>{ui}</PortalScope>
    </SafeAreaProvider>,
  );

test("one row with the chosen value; its pull-down ticks it, and a pick changes it and closes", () => {
  draw(<One />);
  expect(screen.getByLabelText("Category, Food")).toBeTruthy();
  expect(screen.queryByTestId("cat-menu")).toBeNull();
  fireEvent.press(screen.getByTestId("cat"));
  // The form under the menu is hidden from VoiceOver while it's open.
  expect(screen.getByTestId("cat", { includeHiddenElements: true }).props.accessibilityState).toMatchObject({
    expanded: true,
  });
  expect(screen.getByTestId("cat-menu-food").props.accessibilityState).toMatchObject({ checked: true });
  expect(screen.getByTestId("cat-menu-shopping").props.accessibilityState).toMatchObject({ checked: false });
  act(() => fireEvent.press(screen.getByTestId("cat-menu-shopping")));
  expect(screen.queryByTestId("cat-menu")).toBeNull();
  expect(screen.getByLabelText("Category, Shopping")).toBeTruthy();
});

test("a row of several ticks and unticks each, stays open, and the backdrop closes it", () => {
  draw(<Many />);
  fireEvent.press(screen.getByTestId("cat"));
  fireEvent.press(screen.getByTestId("cat-menu-transport"));
  expect(screen.getByTestId("cat-menu")).toBeTruthy();
  expect(screen.getByTestId("cat-menu-transport").props.accessibilityState).toMatchObject({ checked: true });
  fireEvent(screen.getByTestId("cat-menu-backdrop"), "pressIn");
  expect(screen.queryByTestId("cat-menu")).toBeNull();
  expect(screen.getByLabelText("Category, Food, Transport")).toBeTruthy();
  fireEvent.press(screen.getByTestId("cat"));
  fireEvent.press(screen.getByTestId("cat-menu-shopping"));
  fireEvent.press(screen.getByTestId("cat-menu-food"));
  fireEvent(screen.getByTestId("cat-menu-backdrop"), "pressIn");
  expect(screen.getByLabelText("Category, Transport, Shopping")).toBeTruthy();
});

test("several read as their names, or how many past two", () => {
  expect(chosenWords(CATEGORIES, [])).toBe("");
  expect(chosenWords(CATEGORIES, ["transport", "food"])).toBe("Food, Transport");
  expect(chosenWords(CATEGORIES, ["food", "transport", "shopping"])).toBe("3 chosen");
});

test("a row's pull-down opens under it, to its right edge, inside the screen", () => {
  const frame = { x: 0, y: 0, width: 390, height: 844, bottomInset: 0 };
  const anchor = { x: 16, y: 300, width: 358, height: 44 };
  const placed = placeMenu({
    anchor,
    frame,
    size: { width: PICK_MENU_WIDTH, height: 144 },
    gap: SPACE.sm,
    align: "end",
  });
  expect(placed).toEqual({ left: 16 + 358 - PICK_MENU_WIDTH, top: 300 + 44 + SPACE.sm });
  // Low on the screen, it opens over the row.
  const low = placeMenu({
    anchor: { ...anchor, y: 760 },
    frame,
    size: { width: PICK_MENU_WIDTH, height: 144 },
    gap: SPACE.sm,
    align: "end",
  });
  expect(low.top).toBe(760 - SPACE.sm - 144);
});

describe("with the keyboard up", () => {
  afterEach(() => jest.restoreAllMocks());

  test("a tap puts the keyboard away first, and measures the row only once it has gone", () => {
    jest.spyOn(Keyboard, "isVisible").mockReturnValue(true);
    const dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
    let gone: (() => void) | undefined;
    const remove = jest.fn();
    jest.spyOn(Keyboard, "addListener").mockImplementation(((event: string, cb: () => void) => {
      if (event === "keyboardDidHide") gone = cb;
      return { remove } as unknown as EmitterSubscription;
    }) as unknown as typeof Keyboard.addListener);
    draw(<One />);
    const measure = nativeView("cat").measureInWindow;
    measure.mockClear();
    fireEvent.press(screen.getByTestId("cat"));
    expect(dismiss).toHaveBeenCalledTimes(1);
    // The menu waits, unplaced, while the keyboard goes.
    expect(measure).not.toHaveBeenCalled();
    act(() => gone!());
    expect(measure).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalled();
  });

  test("with no keyboard, it measures the row at once and leaves the keyboard alone", () => {
    jest.spyOn(Keyboard, "isVisible").mockReturnValue(false);
    const dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => {});
    draw(<One />);
    const measure = nativeView("cat").measureInWindow;
    measure.mockClear();
    fireEvent.press(screen.getByTestId("cat"));
    expect(dismiss).not.toHaveBeenCalled();
    expect(measure).toHaveBeenCalledTimes(1);
  });
});
