import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { setAppearance } from "@/ui/appearance";
import { FloatingMenu, Menu, MENU_WIDTH } from "@/ui/Menu";
import { PortalScope } from "@/ui/Portal";
import { SPACE, THEME, ThemeInkProvider } from "@/ui/tokens";

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };

type Native = { measureInWindow: jest.Mock };
type TestNode = { instance?: unknown; parent: TestNode | null };
/** The mocked native view behind a test ID (under jest every view shares one measure mock). */
function nativeView(testID: string): Native {
  let el: TestNode | null = screen.getByTestId(testID, { includeHiddenElements: true }) as unknown as TestNode;
  while (el && typeof (el.instance as Partial<Native> | null)?.measureInWindow !== "function") el = el.parent;
  if (!el) throw new Error(`no native view for ${testID}`);
  return el.instance as Native;
}

describe("FloatingMenu", () => {
  afterEach(() => jest.restoreAllMocks());

  it("shows itself beside the anchor once the layer and the menu are measured", () => {
    render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <PortalScope bottomInset={100}>
          <FloatingMenu
            anchor={{ x: 20, y: 200, width: 170, height: 140 }}
            onClose={() => {}}
            label="Gym options"
            items={[{ label: "Delete App", icon: "delete", onPress: () => {} }]}
            testID="menu"
          />
        </PortalScope>
      </SafeAreaProvider>,
    );
    const measure = nativeView("portal-host").measureInWindow;
    measure.mockImplementation((cb: (...box: number[]) => void) => cb(0, 0, 390, 844));
    act(() => fireEvent(screen.getByTestId("portal-host"), "layout", { nativeEvent: { layout: {} } }));
    // The view that places the menu: the nearest one around it that takes its own layout.
    let box = screen.getByTestId("menu");
    while (!box.props.onLayout) box = box.parent!;
    act(() => fireEvent(box, "layout", { nativeEvent: { layout: { width: MENU_WIDTH, height: 60 } } }));
    measure.mockReset();
    // Under the card, centred on it but kept inside the screen's edge.
    expect(StyleSheet.flatten(box.props.style)).toEqual(
      expect.objectContaining({ position: "absolute", left: SPACE.md, top: 348 }),
    );
    expect(StyleSheet.flatten(box.props.style).opacity).toBeUndefined();
  });
});

describe("Menu in each scheme", () => {
  afterEach(() => act(() => setAppearance("system")));

  it.each(["light", "dark"] as const)("draws its card and dividers in the %s scheme", (scheme) => {
    act(() => setAppearance(scheme));
    render(
      <ThemeInkProvider>
        <Menu
          label="Gym options"
          title="Gym"
          items={[
            { label: "Rename", icon: "edit", onPress: () => {} },
            { label: "Delete App", icon: "delete", destructive: true, onPress: () => {} },
          ]}
          testID="menu"
        />
      </ThemeInkProvider>,
    );
    const t = THEME[scheme];
    const card = StyleSheet.flatten(screen.getByTestId("menu").props.style);
    expect(card).toMatchObject({ backgroundColor: t.dark ? t.ink.surface : t.ink.bg, borderColor: t.ink.line });
  });
});
