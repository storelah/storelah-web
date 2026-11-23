// The app page's header on a fixed template (`poc.html` v70 `.apage.app-hd`): in its Home card's palette, the darkest
// step from the top of the screen with the other four rippling in from the bar's top-right corner (kept once the bar
// turns to glass), the big title and the switch white on it on the palette's own track, its glass buttons a frosted
// white; any other app's plain on the page.
import { render, screen } from "@testing-library/react-native";
import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { TemplateBar, TemplatePageHead } from "@/features/app/TemplateBar";
import { COLORS, EXPENSES_PALETTE, LookProvider, lookOf, ON_PAPER, RINGS, TODO_PALETTE } from "@/ui/tokens";

jest.mock("expo-router", () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn(), canGoBack: () => true }),
}));
jest.mock("@/features/capture/BinTarget", () => ({
  BinTarget: ({ children }: { children: React.ReactNode }) => children,
}));

const metrics = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 62, bottom: 34, left: 0, right: 0 } };

function draw(templateSlug: string) {
  const scrollY = { get: () => 0, set: jest.fn() } as never;
  return render(
    <SafeAreaProvider initialMetrics={metrics}>
      <LookProvider look={lookOf(templateSlug)}>
        <TemplateBar
          slug="app"
          name="To-do"
          settings={false}
          claudeOn={false}
          scrollY={scrollY}
          onSettings={jest.fn()}
          onClaude={jest.fn()}
        />
        <TemplatePageHead name="To-do" view="overview" onView={jest.fn()} />
      </LookProvider>
    </SafeAreaProvider>,
  );
}

test("To-do's header is its palette's orange from the top of the screen, its rings, white words and frosted glass", () => {
  draw("todo");
  expect(screen.getByTestId("app-hero")).toHaveStyle({
    backgroundColor: TODO_PALETTE.steps[0],
    // The status bar's 62 and the bar's 52 (round 40: its buttons 4 under the status bar).
    marginTop: -114,
    paddingTop: 114,
  });
  expect(screen.getByTestId("app-big-title")).toHaveStyle({ color: COLORS.paperInk });
  expect(screen.getByTestId("app-bar-paper")).toHaveStyle({ backgroundColor: TODO_PALETTE.steps[0] });
  // Four rings in the bar's top-right, lightest at the corner: 100, 76, 52, 28.
  const rings = screen.getByTestId("app-bar-rings", { includeHiddenElements: true }).props.children as {
    props: { style: StyleProp<ViewStyle> };
  }[];
  const ringStyles = rings.map((r) => StyleSheet.flatten(r.props.style));
  expect(ringStyles.map((r) => [r.width, r.backgroundColor])).toEqual(
    RINGS.header.map((r, i) => [2 * r, TODO_PALETTE.steps[i + 1]]),
  );
  expect(screen.getByTestId("app-back")).toHaveStyle({ backgroundColor: ON_PAPER.glass });
  // The orange's own track, black 18%, so the white words read 4.5:1.
  expect(screen.getByTestId("app-view-switch")).toHaveStyle({ backgroundColor: TODO_PALETTE.track });
});

test("Expenses' header is its navy with its rings, its track white 16%", () => {
  draw("personal-finance");
  expect(screen.getByTestId("app-hero")).toHaveStyle({ backgroundColor: EXPENSES_PALETTE.steps[0] });
  expect(screen.getByTestId("app-bar-rings", { includeHiddenElements: true })).toBeTruthy();
  expect(screen.getByTestId("app-big-title")).toHaveStyle({ color: COLORS.paperInk });
  expect(screen.getByTestId("app-back")).toHaveStyle({ backgroundColor: ON_PAPER.glass });
  expect(screen.getByTestId("app-view-switch")).toHaveStyle({ backgroundColor: EXPENSES_PALETTE.track });
});

test("another app's header stays plain on the page", () => {
  draw("gym");
  expect(screen.queryByTestId("app-hero")).toBeNull();
  expect(screen.queryByTestId("app-bar-paper")).toBeNull();
  expect(screen.queryByTestId("app-bar-rings", { includeHiddenElements: true })).toBeNull();
  expect(screen.getByTestId("app-big-title")).toHaveStyle({ color: COLORS.ink });
  expect(screen.getByTestId("app-back")).toHaveStyle({ backgroundColor: COLORS.surface });
});
