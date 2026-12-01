// The app page's band on a fixed template (board v93 `.apage.app-hd .abar`, rounds 48 to 50 and 58 to 66): in its
// palette, the darkest step from the top of the screen with the other four rippling in from its top-right corner, one
// row of back, the name (28/34, white) and "+" (× on Settings), the page dots under it, one per app; the "Overview |
// Data" switch on the white page under it. Any other look draws the band plain.
import { HugeiconsIcon } from "@hugeicons/react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import * as Reanimated from "react-native-reanimated";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { PAGE_HINT_MS, resetHint } from "@/features/app/pages";
import { bandBody, TemplateBar, TemplatePageHead } from "@/features/app/TemplateBar";
import { setAppearance } from "@/ui/appearance";
import {
  COLORS,
  EXPENSES_PALETTE,
  LookProvider,
  lookOf,
  ON_PAPER,
  RINGS,
  THEME,
  ThemeInkProvider,
  TODO_PALETTE,
} from "@/ui/tokens";

jest.mock("@/features/capture/BinTarget", () => ({
  BinTarget: ({ children }: { children: React.ReactNode }) => children,
}));

const metrics = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, bottom: 34, left: 0, right: 0 } };
const PAGES = [
  { slug: "expenses", name: "Expenses" },
  { slug: "todo", name: "To-do" },
];

function draw(
  templateSlug: string,
  {
    settings = false,
    pages = PAGES,
    slug = "todo",
    openedFrom,
  }: { settings?: boolean; pages?: typeof PAGES; slug?: string; openedFrom?: "home" | "notifications" } = {},
) {
  const scrollY = { get: () => 0, set: jest.fn() } as never;
  const on = { back: jest.fn(), settings: jest.fn(), page: jest.fn() };
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeInkProvider>
        <LookProvider look={lookOf(templateSlug)}>
          <TemplateBar
            slug={slug}
            name="To-do"
            settings={settings}
            scrollY={scrollY}
            pages={pages}
            onBack={on.back}
            onSettings={on.settings}
            onPage={on.page}
            openedFrom={openedFrom}
          />
          <TemplatePageHead view={settings ? "structure" : "overview"} onView={jest.fn()} />
        </LookProvider>
      </ThemeInkProvider>
    </SafeAreaProvider>,
  );
  return on;
}

beforeEach(() => resetHint());
afterEach(() => {
  jest.restoreAllMocks();
  act(() => setAppearance("system"));
});

test("To-do's band is its palette's orange from the top of the screen, its rings, the name white and the glass frosted", () => {
  draw("todo");
  // The status bar's 62, then 4, the 44 row and 20 for the dots.
  expect(screen.getByTestId("app-bar")).toHaveStyle({ height: 62 + 68, paddingTop: 66 });
  expect(screen.getByTestId("app-bar-paper")).toHaveStyle({ backgroundColor: TODO_PALETTE.steps[0] });
  // Four rings in the band's top-right, lightest at the corner: 100, 76, 52, 28.
  const rings = screen.getByTestId("app-bar-rings", { includeHiddenElements: true }).props.children as {
    props: { style: StyleProp<ViewStyle> };
  }[];
  const ringStyles = rings.map((r) => StyleSheet.flatten(r.props.style));
  expect(ringStyles.map((r) => [r.width, r.backgroundColor])).toEqual(
    RINGS.header.map((r, i) => [2 * r, TODO_PALETTE.steps[i + 1]]),
  );
  expect(screen.getByTestId("app-bar-title")).toHaveStyle({
    color: COLORS.paperInk,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.56,
  });
  expect(screen.getByTestId("app-back")).toHaveStyle({ backgroundColor: ON_PAPER.glass, borderRadius: 12 });
  expect(screen.getByTestId("app-settings-button")).toHaveStyle({ backgroundColor: ON_PAPER.glass, borderRadius: 12 });
  expect(screen.getByTestId("app-settings-button").props.accessibilityLabel).toBe("Add to To-do");
  // The switch sits on the white page, on the grey well.
  expect(screen.getByTestId("app-view-switch")).toHaveStyle({ backgroundColor: COLORS.surface, height: 40 });
});

test("Expenses' band is its navy with its rings", () => {
  draw("personal-finance", { slug: "expenses" });
  expect(screen.getByTestId("app-bar-paper")).toHaveStyle({ backgroundColor: EXPENSES_PALETTE.steps[0] });
  expect(screen.getByTestId("app-bar-rings", { includeHiddenElements: true })).toBeTruthy();
  expect(screen.getByTestId("app-bar-title")).toHaveStyle({ color: COLORS.paperInk });
});

test("a dot per app in the shelf's order, the one on show wide; a dot goes to its app, back goes home", () => {
  const on = draw("todo");
  expect(screen.getByTestId("app-dot-expenses").props.accessibilityState).toMatchObject({ selected: false });
  expect(screen.getByTestId("app-dot-todo").props.accessibilityState).toMatchObject({ selected: true });
  fireEvent.press(screen.getByTestId("app-dot-expenses"));
  expect(on.page).toHaveBeenCalledWith("expenses");
  fireEvent.press(screen.getByTestId("app-dot-todo"));
  expect(on.page).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByTestId("app-back"));
  expect(on.back).toHaveBeenCalled();
});

test("the first page opened says where a swipe goes, once a launch", () => {
  draw("personal-finance", { slug: "expenses" });
  expect(screen.getByTestId("app-swipe-hint", { includeHiddenElements: true })).toHaveTextContent("Swipe for To-do");
  screen.unmount();
  draw("todo");
  expect(screen.queryByTestId("app-swipe-hint", { includeHiddenElements: true })).toBeNull();
});

test("back names where it goes: Home, or Notifications for a page opened from a reminder's card", () => {
  draw("todo");
  expect(screen.getByTestId("app-back").props.accessibilityLabel).toBe("Back to Home");
  screen.unmount();
  draw("todo", { openedFrom: "notifications" });
  expect(screen.getByTestId("app-back").props.accessibilityLabel).toBe("Back to Notifications");
});

test("under Reduce Motion the hint still stands its 2.6 s, then gives way with no fade", () => {
  jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
  const delay = jest.spyOn(Reanimated, "withDelay");
  const timing = jest.spyOn(Reanimated, "withTiming");
  draw("personal-finance", { slug: "expenses" });
  expect(screen.getByTestId("app-swipe-hint", { includeHiddenElements: true })).toHaveTextContent("Swipe for To-do");
  // Left to the system setting, Reanimated skips a delay under Reduce Motion and the words go on the first frame.
  expect(delay).toHaveBeenCalledWith(PAGE_HINT_MS, expect.anything(), Reanimated.ReduceMotion.Never);
  expect(timing).toHaveBeenCalledWith(1, expect.objectContaining({ duration: 0 }));
});

test("on Settings the + reads ×, and neither the dots nor the switch show; one app has no dots", () => {
  const on = draw("todo", { settings: true });
  expect(screen.getByTestId("app-settings-button").props.accessibilityLabel).toBe("Close");
  expect(screen.queryByTestId("app-dots")).toBeNull();
  expect(screen.queryByTestId("app-view-switch")).toBeNull();
  expect(screen.getByTestId("app-bar")).toHaveStyle({ height: 62 + bandBody(false) });
  fireEvent.press(screen.getByTestId("app-settings-button"));
  expect(on.settings).toHaveBeenCalled();
  screen.unmount();
  draw("todo", { pages: [PAGES[1]] });
  expect(screen.queryByTestId("app-dots")).toBeNull();
});

test("another look draws the band plain", () => {
  draw("gym");
  expect(screen.queryByTestId("app-bar-paper")).toBeNull();
  expect(screen.queryByTestId("app-bar-rings", { includeHiddenElements: true })).toBeNull();
  expect(screen.getByTestId("app-bar-title")).toHaveStyle({ color: COLORS.ink });
  expect(screen.getByTestId("app-back")).toHaveStyle({ backgroundColor: COLORS.surface });
});

// Dark mode (Settings › Appearance): a band with no colour reads the dark page's bar glass, greys and ink; on the app's
// colour the band and its frosted white glass stay as they are, their icons the near-black in both schemes.
test.each(["light", "dark"] as const)("another look's plain band follows the %s page", (scheme) => {
  act(() => setAppearance(scheme));
  draw("gym");
  const t = THEME[scheme];
  expect(screen.getByTestId("app-bar")).toHaveStyle({ backgroundColor: t.barGlass });
  expect(screen.getByTestId("app-bar-title")).toHaveStyle({ color: t.ink.ink });
  expect(screen.getByTestId("app-back")).toHaveStyle({ backgroundColor: t.ink.surface });
  expect(screen.UNSAFE_getAllByType(HugeiconsIcon)[0].props.color).toBe(t.ink.ink);
});

test.each(["light", "dark"] as const)("To-do's band and its glass icons are the same in %s", (scheme) => {
  act(() => setAppearance(scheme));
  draw("todo");
  expect(screen.getByTestId("app-bar-paper")).toHaveStyle({ backgroundColor: TODO_PALETTE.steps[0] });
  expect(screen.getByTestId("app-back")).toHaveStyle({ backgroundColor: ON_PAPER.glass });
  expect(screen.getByTestId("app-bar-title")).toHaveStyle({ color: COLORS.paperInk });
  for (const icon of screen.UNSAFE_getAllByType(HugeiconsIcon)) expect(icon.props.color).toBe(THEME.light.ink.ink);
});
