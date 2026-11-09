// The app page's header on a fixed template (`poc.html` v69 `.apage.app-hd`): To-do's in its orange and Expenses' in its
// cyan, the big title and the switch white on it, its glass buttons a frosted white; any other app's plain on the page.
import { render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { TemplateBar, TemplatePageHead } from "@/features/app/TemplateBar";
import { COLORS, LookProvider, lookOf, ON_PAPER } from "@/ui/tokens";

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

test("To-do's header is its orange from the top of the screen, white words and frosted glass on it", () => {
  draw("todo");
  expect(screen.getByTestId("app-hero")).toHaveStyle({
    backgroundColor: COLORS.paperTodo,
    marginTop: -118,
    paddingTop: 118,
  });
  expect(screen.getByTestId("app-big-title")).toHaveStyle({ color: COLORS.paperInk });
  expect(screen.getByTestId("app-bar-paper")).toBeTruthy();
  expect(screen.getByTestId("app-back")).toHaveStyle({ backgroundColor: ON_PAPER.glass });
  expect(screen.getByTestId("app-view-switch")).toHaveStyle({ backgroundColor: ON_PAPER.track });
});

test("Expenses' header is its cyan, as To-do's is its orange", () => {
  draw("personal-finance");
  expect(screen.getByTestId("app-hero")).toHaveStyle({ backgroundColor: COLORS.paperExpenses });
  expect(screen.getByTestId("app-big-title")).toHaveStyle({ color: COLORS.paperInk });
  expect(screen.getByTestId("app-back")).toHaveStyle({ backgroundColor: ON_PAPER.glass });
});

test("another app's header stays plain on the page", () => {
  draw("gym");
  expect(screen.queryByTestId("app-hero")).toBeNull();
  expect(screen.queryByTestId("app-bar-paper")).toBeNull();
  expect(screen.getByTestId("app-big-title")).toHaveStyle({ color: COLORS.ink });
  expect(screen.getByTestId("app-back")).toHaveStyle({ backgroundColor: COLORS.surface });
});
