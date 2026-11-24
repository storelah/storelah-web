// Round 44: every top-level title is iOS's Large Title, 34/41, and the first header button sits 4 under the status bar
// on an app's page, as the board's Home, Notifications and app headers put it (y 62 under its 58 pt status bar).
import { render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { TemplateBar, TemplatePageHead, useTemplateBarHeight } from "@/features/app/TemplateBar";
import { HEADER_MATERIAL, HEADER_MATERIAL_DARK, LARGE_TITLE } from "@/features/shell/headers";
import { LookProvider, TEXT, lookOf } from "@/ui/tokens";

jest.mock("expo-router", () => ({
  router: { push: jest.fn() },
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn(), canGoBack: () => true }),
}));
jest.mock("@/features/capture/BinTarget", () => ({
  BinTarget: ({ children }: { children: React.ReactNode }) => children,
}));

const TOP = 62;
const metrics = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: TOP, bottom: 34, left: 0, right: 0 } };

test("the Large Title role is 34/41", () => {
  expect(TEXT.largeTitle).toMatchObject({ fontSize: 34, lineHeight: 41 });
});

test("native large titles (Notifications, Settings) are drawn in it, on the light and the dark material", () => {
  expect(LARGE_TITLE).toEqual({ fontFamily: TEXT.largeTitle.fontFamily, fontSize: 34 });
  expect(HEADER_MATERIAL.headerLargeTitleStyle).toEqual(LARGE_TITLE);
  expect(HEADER_MATERIAL_DARK.headerLargeTitleStyle).toMatchObject(LARGE_TITLE);
});

test("an app page's big title is the Large Title, and its bar's buttons sit 4 under the status bar", () => {
  const scrollY = { get: () => 0, set: jest.fn() } as never;
  let barHeight = 0;
  function Probe() {
    barHeight = useTemplateBarHeight();
    return null;
  }
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <LookProvider look={lookOf("todo")}>
        <Probe />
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
  expect(StyleSheet.flatten(screen.getByTestId("app-big-title").props.style)).toMatchObject({
    fontSize: 34,
    lineHeight: 41,
  });
  // 44 pt buttons centred in the bar's body under the status bar: 4 above them and 4 below.
  expect(barHeight).toBe(TOP + 52);
  expect((barHeight - TOP - 44) / 2).toBe(4);
});
