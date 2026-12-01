// "Change by voice" on a row's preview (round 76; features/capture/ChangeByVoice.tsx) and the wash a change gives the
// values it moved (features/capture/change-wash.tsx): the mic beside Edit runs the dock's own recording aimed at the
// entry, a second tap sends it with the entry, closing the preview throws it away, and only what changed is washed.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { AppState, BackHandler } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { mixHex } from "@storelah/shared/theme/chart";

import { useAimedPreviews } from "@/features/capture/aimed-previews";
import { ChangeByVoiceLayer } from "@/features/capture/ChangeByVoice";
import { changedSlots } from "@/features/capture/change-wash";
import { DockProvider, type DockRecorder } from "@/features/capture/Dock";
import type { RowViewModel } from "@/features/record/preview";
import { RowPreview } from "@/features/record/RowPreview";
import { DOUBLE_TAP_MS, useDockStore } from "@/store/dock";
import { useDockTargetStore } from "@/store/dock-target";
import { setAppearance } from "@/ui/appearance";
import { THEME, ThemeInkProvider } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
let mockSession = "ready";
jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: mockSession, me: { user: { id: "user-a" } } }),
}));
const mockQueue = { submit: jest.fn(async () => {}), dismiss: jest.fn() };
jest.mock("@/features/capture/queue", () => ({
  useCaptureQueue: () => mockQueue,
  useCaptureCards: () => [],
  onCaptureChanged: () => () => {},
}));
jest.mock("@/features/capture/transport", () => ({ warmCapture: jest.fn() }));

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={metrics}>
      <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
    </SafeAreaProvider>
  );
}

const model: RowViewModel = {
  title: "Chicken rice",
  amount: "RM 15.00",
  done: null,
  rows: [],
  badges: [
    { label: "Category", text: "Food", late: false },
    { label: "Day", text: "Today", late: false },
  ],
  more: [],
};

const recorder = () => ({ start: jest.fn(async () => {}), finish: jest.fn(async () => {}) }) satisfies DockRecorder;

function Preview({ voice = "rec-1", layer = true }: { voice?: string; layer?: boolean }) {
  return (
    <>
      <RowPreview
        model={model}
        app="Expenses"
        more={false}
        onMore={() => {}}
        onClose={() => {}}
        onEdit={() => {}}
        voice={voice}
      />
      {layer ? <ChangeByVoiceLayer recordId={voice} /> : null}
    </>
  );
}

beforeEach(() => {
  jest
    .spyOn(BackHandler, "addEventListener")
    .mockImplementation((() => ({ remove: () => {} })) as unknown as typeof BackHandler.addEventListener);
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((() => ({ remove: () => {} })) as unknown as typeof AppState.addEventListener);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  mockSession = "ready";
  useDockStore.getState().reset();
  useDockTargetStore.setState({ appId: null, change: null, changing: null });
});

describe("the preview's mic", () => {
  it("sits beside Edit, and is not there without a dock above, or for a read-only session", () => {
    const { unmount } = render(<Preview />, { wrapper: Wrapper });
    expect(screen.queryByRole("button", { name: "Change by voice" })).toBeNull();
    unmount();

    render(
      <DockProvider recorder={recorder()}>
        <Preview />
      </DockProvider>,
      { wrapper: Wrapper },
    );
    expect(screen.getByRole("button", { name: "Change by voice" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Edit" })).toBeOnTheScreen();
  });

  it("is hidden for a read-only session", () => {
    mockSession = "readOnly";
    render(
      <DockProvider recorder={recorder()}>
        <Preview />
      </DockProvider>,
      { wrapper: Wrapper },
    );
    expect(screen.queryByRole("button", { name: "Change by voice" })).toBeNull();
  });

  it("records with the dock's own flow aimed at the entry, and a second tap sends it with the entry", () => {
    jest.useFakeTimers({ now: 10_000 });
    const rec = recorder();
    render(
      <DockProvider recorder={rec}>
        <Preview />
      </DockProvider>,
      { wrapper: Wrapper },
    );
    fireEvent.press(screen.getByRole("button", { name: "Change by voice" }));
    expect(rec.start).toHaveBeenCalledTimes(1);
    expect(useDockStore.getState().phase).toBe("recording");
    // The mic turns into the stop square, and the waveform shows over the sheet.
    expect(screen.getByRole("button", { name: "Stop and send" })).toBeOnTheScreen();
    expect(screen.getByTestId("row-preview-voice-stop")).toBeOnTheScreen();
    expect(screen.getByTestId("row-preview-voice-layer")).toBeOnTheScreen();
    // One recording only: the dock's next one files as usual.
    expect(useDockTargetStore.getState().change).toBeNull();

    act(() => jest.advanceTimersByTime(DOUBLE_TAP_MS + 10));
    fireEvent.press(screen.getByRole("button", { name: "Stop and send" }));
    expect(rec.finish).toHaveBeenCalledWith(true, null, "rec-1");
    expect(useDockStore.getState().phase).toBe("idle");
    expect(screen.getByRole("button", { name: "Change by voice" })).toBeOnTheScreen();
  });

  it("throws the recording away when the preview closes while it records: nothing changes", () => {
    jest.useFakeTimers({ now: 10_000 });
    const rec = recorder();
    const { rerender } = render(
      <DockProvider recorder={rec}>
        <Preview />
      </DockProvider>,
      { wrapper: Wrapper },
    );
    fireEvent.press(screen.getByRole("button", { name: "Change by voice" }));
    rerender(
      <DockProvider recorder={rec}>
        <></>
      </DockProvider>,
    );
    expect(rec.finish).toHaveBeenCalledWith(false, null, "rec-1");
    expect(useDockStore.getState().phase).toBe("idle");
  });
});

describe("the preview's change layer", () => {
  it("marks its entry while it is mounted, so the dock's overlay leaves that change's card to it", () => {
    const { unmount } = render(
      <DockProvider recorder={recorder()}>
        <Preview />
      </DockProvider>,
      { wrapper: Wrapper },
    );
    expect(useAimedPreviews.getState().open).toEqual({ "rec-1": 1 });
    unmount();
    expect(useAimedPreviews.getState().open).toEqual({});
  });
});

describe("the wash of a change", () => {
  it("washes only the values a change moved, once", () => {
    const before: RowViewModel = {
      ...model,
      amount: "RM 12.00",
      badges: [
        { label: "Category", text: "Food", late: false },
        { label: "Day", text: "Yesterday", late: false },
      ],
    };
    const slots = changedSlots(model, before);
    expect([...slots].sort()).toEqual(["amount", "badge:Day"]);
    render(
      <RowPreview
        model={model}
        app="Expenses"
        more={false}
        onMore={() => {}}
        onClose={() => {}}
        wash={{ slots, at: 1 }}
      />,
      {
        wrapper: Wrapper,
      },
    );
    expect(screen.getByTestId("preview-wash-amount")).toBeOnTheScreen();
    expect(screen.getByTestId("preview-wash-badge:Day")).toBeOnTheScreen();
    expect(screen.queryByTestId("preview-wash-badge:Category")).toBeNull();
  });
});

describe("the preview in each scheme (Settings › Appearance)", () => {
  afterEach(() => act(() => setAppearance("system")));

  it.each(["light", "dark"] as const)("draws its values in the page's inks and greys, %s", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    const todo: RowViewModel = {
      title: "Call the bank",
      amount: "",
      done: false,
      rows: [{ label: "Notes", text: "Before noon", late: false }],
      badges: [{ label: "Due", text: "Yesterday", late: true }],
      more: [{ label: "Last edited", text: "5 hr ago", late: false }],
    };
    render(
      <ThemeInkProvider>
        <RowPreview model={todo} app="To-do" more onMore={() => {}} onClose={() => {}} />
      </ThemeInkProvider>,
      { wrapper: Wrapper },
    );
    expect(screen.getByTestId("row-preview-title")).toHaveStyle({ color: t.ink.ink });
    expect(screen.getByTestId("row-preview-tick-ring")).toHaveStyle({ borderColor: t.tickRing });
    expect(screen.getByTestId("preview-Notes")).toHaveStyle({ color: t.ink.ink2 });
    expect(screen.getByTestId("preview-badge-Due")).toHaveStyle({ backgroundColor: t.ink.surface });
    // `--c-over-ink`: the red a fifth toward the ink in light, the lighter red itself in dark.
    expect(screen.getByText("Yesterday")).toHaveStyle({
      color: scheme === "dark" ? t.over : mixHex(t.over, t.ink.ink, 0.8),
    });
    expect(screen.getByTestId("preview-Last edited")).toHaveStyle({ color: t.secondaryText });
  });
});
