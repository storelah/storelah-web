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

test("an app page's name is in its band at 28/34, and the band's buttons sit 4 under the status bar", () => {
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
          scrollY={scrollY}
          pages={[]}
          onBack={jest.fn()}
          onSettings={jest.fn()}
          onPage={jest.fn()}
        />
        <TemplatePageHead view="overview" onView={jest.fn()} />
      </LookProvider>
    </SafeAreaProvider>,
  );
  // Board v93 `.aname`: the name is the band's own, 28/34 (design-system.md's "app page's header").
  expect(StyleSheet.flatten(screen.getByTestId("app-bar-title").props.style)).toMatchObject({
    fontSize: 28,
    lineHeight: 34,
  });
  // The 44 pt row 4 under the status bar, 12 under it with no dots (`.abar`: 58, the row, 12).
  expect(screen.getByTestId("app-bar")).toHaveStyle({ paddingTop: TOP + 4 });
  expect(barHeight).toBe(TOP + 4 + 44 + 12);
});
