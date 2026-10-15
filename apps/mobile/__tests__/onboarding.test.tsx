import { fireEvent, render as rtlRender, renderHook, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import OnboardingScreen from "../app/onboarding";
import { Onboarding, STEPS } from "@/features/onboarding/Onboarding";
import { markOnboarded, useOnboardingOnce } from "@/features/onboarding/useOnboarding";
import { kv } from "@/lib/kv";

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, canGoBack: () => true, replace: jest.fn() }),
}));

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const render = (ui: ReactElement) => rtlRender(<SafeAreaProvider initialMetrics={METRICS}>{ui}</SafeAreaProvider>);

const press = (name: string) =>
  fireEvent(screen.getByRole("button", { name }), "accessibilityAction", { nativeEvent: { actionName: "activate" } });

beforeEach(() => {
  mockPush.mockClear();
  mockBack.mockClear();
  kv.remove("storelah:onboarded");
});

describe("Onboarding", () => {
  it("walks the four steps and finishes on the last", () => {
    const onDone = jest.fn();
    render(<Onboarding onDone={onDone} />);
    for (const [i, title] of STEPS.entries()) {
      expect(screen.getByRole("header", { name: title })).toBeOnTheScreen();
      expect(screen.getByText(`Step ${i + 1} of ${STEPS.length}`)).toBeOnTheScreen();
      if (i < STEPS.length - 1) press("Next");
    }
    press("Back");
    expect(screen.getByRole("header", { name: STEPS[2] })).toBeOnTheScreen();
    press("Next");
    press("Get Started");
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("can be skipped from the first step", () => {
    const onDone = jest.fn();
    render(<Onboarding onDone={onDone} />);
    press("Skip");
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("opens once per device", () => {
    const { rerender } = renderHook(({ on }: { on: boolean }) => useOnboardingOnce(on), {
      initialProps: { on: false },
    });
    expect(mockPush).not.toHaveBeenCalled();
    rerender({ on: true });
    expect(mockPush).toHaveBeenCalledWith("/onboarding");

    markOnboarded();
    mockPush.mockClear();
    renderHook(() => useOnboardingOnce(true));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("counts as seen when dismissed without Skip (Android back, swipe)", () => {
    const first = renderHook(() => useOnboardingOnce(true));
    expect(mockPush).toHaveBeenCalledTimes(1);
    // The modal is popped by the system: neither Skip nor Get Started runs.
    first.unmount();
    expect(kv.get("storelah:onboarded")).toBe(true);

    mockPush.mockClear();
    renderHook(() => useOnboardingOnce(true));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("the screen marks itself seen on open, and closes on Skip", () => {
    render(<OnboardingScreen />);
    expect(kv.get("storelah:onboarded")).toBe(true);
    press("Skip");
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});
