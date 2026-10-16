import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { AppState, BackHandler } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { CaptureCard } from "@storelah/shared/capture/queue-core";

import { DockOrb, DockOverlay, DockProvider, type DockRecorder } from "@/features/capture/Dock";
import { JobCardStack, cardStatus, cardTitle } from "@/features/capture/JobCardStack";
import { warmCapture } from "@/features/capture/transport";
import { FAILED_STAY_MS, FILED_REST_MS, MAX_RECORDING_MS, WARM_EVERY_MS, useDockStore } from "@/store/dock";
import { useDockTargetStore } from "@/store/dock-target";
import { haptic } from "@/ui/haptics";

// The dock reaches the API client through the records invalidation; the session cookie is stubbed.
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: "ready", me: { user: { id: "user-a" } } }),
}));

const mockQueue = { submit: jest.fn(async () => {}), dismiss: jest.fn() };
let mockCards: CaptureCard[] = [];
jest.mock("@/features/capture/queue", () => ({
  useCaptureQueue: () => mockQueue,
  useCaptureCards: () => mockCards,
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

function renderDock(recorder: DockRecorder | null = null) {
  return render(
    <DockProvider recorder={recorder}>
      <DockOrb />
      <DockOverlay />
    </DockProvider>,
    { wrapper: Wrapper },
  );
}

const activate = (el: Parameters<typeof fireEvent>[0]) =>
  fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "activate" } });

let backHandlers: (() => boolean | null | undefined)[] = [];
let appStateHandlers: ((s: string) => void)[] = [];

beforeEach(() => {
  backHandlers = [];
  appStateHandlers = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_e: string, h: () => boolean) => {
    backHandlers.push(h);
    return { remove: () => (backHandlers = backHandlers.filter((x) => x !== h)) };
  }) as unknown as typeof BackHandler.addEventListener);
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_e: string, h: (s: string) => void) => {
    appStateHandlers.push(h);
    return { remove: () => (appStateHandlers = appStateHandlers.filter((x) => x !== h)) };
  }) as unknown as typeof AppState.addEventListener);
  useDockTargetStore.setState({ appId: null });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  mockQueue.submit.mockClear();
  mockQueue.dismiss.mockClear();
  (warmCapture as jest.Mock).mockClear();
  mockCards = [];
  useDockStore.getState().reset();
});

const pressBack = () => backHandlers.map((h) => h()).some(Boolean);

describe("Dock without voice", () => {
  it("opens the text field from the orb and sends the entry into the open app", () => {
    useDockTargetStore.setState({ appId: "app-1" });
    renderDock();
    activate(screen.getByRole("button", { name: "Capture" }));
    const input = screen.getByTestId("text-capture-input");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    fireEvent.changeText(input, "  nasi lemak, five ringgit  ");
    activate(screen.getByRole("button", { name: "Send" }));
    expect(mockQueue.submit).toHaveBeenCalledWith({ kind: "text", text: "nasi lemak, five ringgit", appId: "app-1" });
    expect(screen.queryByTestId("text-capture")).toBeNull();
  });

  it("leaves appId out when no app is open, and sends on the return key", () => {
    renderDock();
    activate(screen.getByRole("button", { name: "Type instead" }));
    const input = screen.getByTestId("text-capture-input");
    fireEvent.changeText(input, "coffee 4");
    fireEvent(input, "submitEditing");
    expect(mockQueue.submit).toHaveBeenCalledWith({ kind: "text", text: "coffee 4" });
  });

  it("never sends an empty entry", () => {
    renderDock();
    activate(screen.getByRole("button", { name: "Type instead" }));
    fireEvent.changeText(screen.getByTestId("text-capture-input"), "   ");
    fireEvent(screen.getByTestId("text-capture-input"), "submitEditing");
    expect(mockQueue.submit).not.toHaveBeenCalled();
  });

  it("closes the text field on Android back, then lets back through", () => {
    renderDock();
    activate(screen.getByRole("button", { name: "Type instead" }));
    expect(screen.getByTestId("text-capture")).toBeOnTheScreen();
    let handled = false;
    act(() => {
      handled = pressBack();
    });
    expect(handled).toBe(true);
    expect(screen.queryByTestId("text-capture")).toBeNull();
    expect(pressBack()).toBe(false);
  });
});

describe("Dock with a recorder", () => {
  function recorder() {
    return { start: jest.fn(async () => {}), finish: jest.fn(async () => {}) } satisfies DockRecorder;
  }

  it("records on a tap, warms at the start and every 3 s, ignores a double tap, sends into the open app", () => {
    jest.useFakeTimers({ now: 10_000 });
    useDockTargetStore.setState({ appId: "app-1" });
    const rec = recorder();
    renderDock(rec);
    activate(screen.getByRole("button", { name: "Record" }));
    expect(rec.start).toHaveBeenCalledTimes(1);
    expect(warmCapture).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Stop and send" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Type instead" })).toBeNull();

    act(() => jest.advanceTimersByTime(100));
    activate(screen.getByRole("button", { name: "Stop and send" }));
    expect(rec.finish).not.toHaveBeenCalled();

    act(() => jest.advanceTimersByTime(WARM_EVERY_MS));
    expect(warmCapture).toHaveBeenCalledTimes(2);

    activate(screen.getByRole("button", { name: "Stop and send" }));
    expect(rec.finish).toHaveBeenCalledWith(true, "app-1");
    act(() => jest.advanceTimersByTime(WARM_EVERY_MS * 3));
    expect(warmCapture).toHaveBeenCalledTimes(2);
  });

  it("sends a forgotten recording at the time limit", () => {
    jest.useFakeTimers({ now: 10_000 });
    const rec = recorder();
    renderDock(rec);
    activate(screen.getByRole("button", { name: "Record" }));
    act(() => jest.advanceTimersByTime(MAX_RECORDING_MS));
    expect(rec.finish).toHaveBeenCalledWith(true, null);
    expect(screen.getByRole("button", { name: "Record" })).toBeOnTheScreen();
  });

  it("sends when backgrounded after 300 ms, and throws away a shorter one", () => {
    jest.useFakeTimers({ now: 10_000 });
    const rec = recorder();
    renderDock(rec);
    activate(screen.getByRole("button", { name: "Record" }));
    act(() => appStateHandlers.forEach((h) => h("background")));
    expect(rec.finish).toHaveBeenLastCalledWith(false, null);

    act(() => jest.advanceTimersByTime(1_000));
    activate(screen.getByRole("button", { name: "Record" }));
    act(() => appStateHandlers.forEach((h) => h("inactive")));
    expect(rec.finish).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(500));
    act(() => appStateHandlers.forEach((h) => h("background")));
    expect(rec.finish).toHaveBeenLastCalledWith(true, null);
  });

  it("cancels a recording on Android back", () => {
    jest.useFakeTimers({ now: 10_000 });
    const rec = recorder();
    renderDock(rec);
    activate(screen.getByRole("button", { name: "Record" }));
    let handled = false;
    act(() => {
      handled = pressBack();
    });
    expect(handled).toBe(true);
    expect(rec.finish).toHaveBeenCalledWith(false, null);
  });

  it("shows a note when the microphone cannot open", async () => {
    const rec = recorder();
    rec.start.mockRejectedValueOnce(new Error("permission denied"));
    renderDock(rec);
    await act(async () => activate(screen.getByRole("button", { name: "Record" })));
    expect(screen.getByText("Microphone unavailable: permission denied")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Record" })).toBeOnTheScreen();
  });
});

describe("JobCardStack", () => {
  const card = (c: Partial<CaptureCard>): CaptureCard => ({
    key: "k",
    kind: "text",
    heard: "nasi lemak",
    state: "thinking",
    createdAt: 0,
    ...c,
  });

  it("names the step in words, and how it ended", () => {
    expect(cardStatus(card({ state: "sending" }))).toBe("Sending");
    expect(cardStatus(card({ state: "sending", waiting: "offline" }))).toBe("Waiting for a connection");
    expect(cardStatus(card({ stage: "transcribing" }))).toBe("Working out what you said");
    expect(cardStatus(card({ stage: "filing", stageDetail: { table: "Expenses" } }))).toBe("Filing in Expenses");
    expect(cardStatus(card({ state: "filed", routed: true, stageDetail: { app: "Money" } }))).toBe("Saved to Money");
    expect(cardStatus(card({ state: "failed" }))).toBe("Not saved");
    expect(cardTitle(card({}))).toBe("“nasi lemak”");
  });

  it("titles a saved card by its entry", () => {
    const result = {
      capture: { entries: [{ item: "nasi lemak", amount: 5 }] },
      collection: { label: "Expenses", fields: [{ key: "item", type: "text" }] },
    } as unknown as CaptureCard["result"];
    expect(cardTitle(card({ state: "filed", result }))).toBe("nasi lemak");
    expect(cardStatus(card({ state: "filed", result }))).toBe("Saved to Expenses");
  });

  it("clears a filed card after its rest and a failure after 8 s, newest three shown", () => {
    jest.useFakeTimers();
    const onDismiss = jest.fn();
    const cards = [
      card({ key: "old" }),
      card({ key: "a", state: "filed" }),
      card({ key: "b", state: "failed", error: "This was not saved." }),
      card({ key: "d", state: "sending", waiting: "offline" }),
    ];
    render(<JobCardStack cards={cards} onDismiss={onDismiss} />);
    expect(screen.queryByTestId("job-card-old")).toBeNull();
    expect(screen.getByText("This was not saved.")).toBeOnTheScreen();
    expect(screen.getByText("Waiting for a connection")).toBeOnTheScreen();
    act(() => jest.advanceTimersByTime(FILED_REST_MS));
    expect(onDismiss).toHaveBeenCalledWith("a");
    expect(onDismiss).not.toHaveBeenCalledWith("b");
    act(() => jest.advanceTimersByTime(FAILED_STAY_MS - FILED_REST_MS));
    expect(onDismiss).toHaveBeenCalledWith("b");
    activate(screen.getByTestId("job-card-dismiss-d"));
    expect(onDismiss).toHaveBeenCalledWith("d");
  });

  it("buzzes an outcome once per card, not again when the stack mounts it anew", () => {
    const error = jest.spyOn(haptic, "error");
    const success = jest.spyOn(haptic, "success");
    const cards = [card({ key: "felt-1", state: "failed", error: "No." }), card({ key: "felt-2", state: "filed" })];
    const first = render(<JobCardStack cards={cards} onDismiss={() => {}} />);
    expect(error).toHaveBeenCalledTimes(1);
    expect(success).toHaveBeenCalledTimes(1);
    first.unmount();
    render(<JobCardStack cards={cards} onDismiss={() => {}} />);
    expect(error).toHaveBeenCalledTimes(1);
    expect(success).toHaveBeenCalledTimes(1);
    error.mockRestore();
    success.mockRestore();
  });

  it("hides the cards while typing", () => {
    mockCards = [card({ key: "x" })];
    renderDock();
    expect(screen.getByTestId("job-card-x")).toBeOnTheScreen();
    activate(screen.getByRole("button", { name: "Type instead" }));
    expect(screen.queryByTestId("job-card-x")).toBeNull();
  });
});
