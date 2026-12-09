import CancelCircleIcon from "@hugeicons/core-free-icons/CancelCircleIcon";
import MinusSignIcon from "@hugeicons/core-free-icons/MinusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import * as Audio from "expo-audio";
import { BlurView } from "expo-blur";
import { AccessibilityInfo, AppState, BackHandler, Dimensions, StyleSheet } from "react-native";
import { getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { EDIT_REFUSED } from "@storelah/shared/capture/held-reason";
import { NEEDS_NOTICE, type CaptureCard } from "@storelah/shared/capture/queue-core";

import { useAimedPreviews } from "@/features/capture/aimed-previews";
import { DockOrb, DockOverlay, DockProvider, QUOTA_FULL_LABEL, type DockRecorder } from "@/features/capture/Dock";
import {
  JobCardStack,
  LATE_NOTE,
  cardAppSlug,
  WAITING_NOTE,
  cardLabel,
  cardStatus,
  cardTitle,
} from "@/features/capture/JobCardStack";
import { DockVeil } from "@/features/capture/Veil";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { askingForMicrophone, ensureMicrophone } from "@/features/capture/microphone";
import { warmCapture } from "@/features/capture/transport";
import { FINISH_MS, wavePoints } from "@/features/capture/progress";
import type { Usage } from "@/features/capture/quota";
import { PLANS_NOTE, UPGRADES_SOON, useUpgradeSheet } from "@/features/capture/UpgradeSheet";
import {
  FAILED_STAY_MS,
  FILED_REST_MS,
  MAX_RECORDING_MS,
  MIC_HOLD_MS,
  WARM_EVERY_MS,
  useDockStore,
} from "@/store/dock";
import { useHomeStore } from "@/store/home";
import { useDockTargetStore } from "@/store/dock-target";
import { haptic } from "@/ui/haptics";
import { setAppearance } from "@/ui/appearance";
import { CAPTURE_CARD, captureCardShadow, COLORS, DOCK, FONTS, MIC, THEME, ThemeInkProvider } from "@/ui/tokens";

// The dock reaches the API client through the records invalidation; the session cookie is stubbed.
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
// This week's Entries as me says (round 88: the mic reads it, never the server, before recording).
let mockUsage: Usage[] = [];
jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: "ready", me: { user: { id: "user-a" }, usage: mockUsage } }),
}));

const mockQueue = { submit: jest.fn(async () => {}), dismiss: jest.fn() };
let mockCards: CaptureCard[] = [];
jest.mock("@/features/capture/queue", () => ({
  useCaptureQueue: () => mockQueue,
  useCaptureCards: () => mockCards,
  onCaptureChanged: () => () => {},
}));
jest.mock("@/features/capture/transport", () => ({ warmCapture: jest.fn() }));
let mockReduceTransparency = false;
jest.mock("@/features/shell/useReduceTransparency", () => ({ useReduceTransparency: () => mockReduceTransparency }));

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
      <DockVeil />
      <DockOrb />
      <DockOverlay />
    </DockProvider>,
    { wrapper: Wrapper },
  );
}

/** The dock as the app mounts it: no recorder given, so it records with the phone's own (expo-audio, mocked). */
function renderPlatformDock() {
  return render(
    <DockProvider>
      <DockOrb />
      <DockOverlay />
    </DockProvider>,
    { wrapper: Wrapper },
  );
}

// The orb's face and the veil are hidden from assistive tech (the button carries the label).
const hidden = { includeHiddenElements: true } as const;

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
  mockUsage = [];
  mockReduceTransparency = false;
  useUpgradeSheet.setState({ open: false, aside: null });
  useFlowToast.getState().clear();
  useDockStore.getState().reset();
  useHomeStore.setState({ focused: false, shown: null });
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
    activate(screen.getByRole("button", { name: "Capture" }));
    const input = screen.getByTestId("text-capture-input");
    fireEvent.changeText(input, "coffee 4");
    fireEvent(input, "submitEditing");
    expect(mockQueue.submit).toHaveBeenCalledWith({ kind: "text", text: "coffee 4" });
  });

  it("never sends an empty entry", () => {
    renderDock();
    activate(screen.getByRole("button", { name: "Capture" }));
    fireEvent.changeText(screen.getByTestId("text-capture-input"), "   ");
    fireEvent(screen.getByTestId("text-capture-input"), "submitEditing");
    expect(mockQueue.submit).not.toHaveBeenCalled();
  });

  it("closes the text field on Android back, then lets back through", () => {
    renderDock();
    activate(screen.getByRole("button", { name: "Capture" }));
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

  it("files a recording into the app it started on, even when the page changes before it ends", () => {
    jest.useFakeTimers({ now: 10_000 });
    useDockTargetStore.setState({ appId: "app-1" });
    const rec = recorder();
    renderDock(rec);
    activate(screen.getByRole("button", { name: "Record" }));
    act(() => useDockTargetStore.setState({ appId: null }));
    act(() => jest.advanceTimersByTime(1_000));
    activate(screen.getByRole("button", { name: "Stop and send" }));
    expect(rec.finish).toHaveBeenLastCalledWith(true, "app-1");

    // The next recording takes the app that is open then.
    act(() => jest.advanceTimersByTime(1_000));
    activate(screen.getByRole("button", { name: "Record" }));
    act(() => jest.advanceTimersByTime(1_000));
    activate(screen.getByRole("button", { name: "Stop and send" }));
    expect(rec.finish).toHaveBeenLastCalledWith(true, null);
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

  it("keeps recording through the permission dialog, which Android reports as leaving the app", async () => {
    jest.useFakeTimers({ now: 10_000 });
    (Audio as unknown as { __setPermission(granted: boolean, canAskAgain?: boolean): void }).__setPermission(false);
    let answer: (v: unknown) => void = () => {};
    (Audio.requestRecordingPermissionsAsync as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const rec = { start: jest.fn(() => ensureMicrophone()), finish: jest.fn(async () => {}) } satisfies DockRecorder;
    renderDock(rec);
    await act(async () => activate(screen.getByRole("button", { name: "Record" })));
    expect(askingForMicrophone()).toBe(true);
    act(() => appStateHandlers.forEach((h) => h("background")));
    await act(async () => answer({ granted: true, canAskAgain: true, status: "granted", expires: "never" }));
    act(() => appStateHandlers.forEach((h) => h("active")));
    expect(rec.finish).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Stop and send" })).toBeOnTheScreen();

    // Leaving the app for real still ends the take.
    act(() => jest.advanceTimersByTime(1_000));
    act(() => appStateHandlers.forEach((h) => h("background")));
    expect(rec.finish).toHaveBeenCalledWith(true, null);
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

describe("Recording surface", () => {
  function levelRecorder() {
    let emit: ((l: number) => void) | null = null;
    const off = jest.fn(() => void (emit = null));
    const rec = {
      start: jest.fn(async () => {}),
      finish: jest.fn(async () => {}),
      onLevel: jest.fn((cb: (l: number) => void) => {
        emit = cb;
        return off;
      }),
    } satisfies DockRecorder;
    return { rec, off, emit: (l: number) => emit?.(l) };
  }

  it("draws the microphone in the dock's ink on its round glass, and while recording veils the page, the mic a stop square", () => {
    jest.useFakeTimers({ now: 10_000 });
    const { rec, off } = levelRecorder();
    renderDock(rec);
    // Board v110 (round 81): at rest the microphone in the dock's ink, as the bell in front, on its round glass; recording
    // or held (round 68), the brand blue circle with its mark in white, and no lift.
    expect(MIC.disc).toBe(COLORS.brand);
    expect(MIC.ink).toBe("#ffffff");
    expect(screen.getByTestId("dock-mic-glass", hidden)).toBeOnTheScreen();
    expect(screen.queryByTestId("dock-mic-disc", hidden)).toBeNull();
    const glyph = screen.getByTestId("dock-mic-glyph", hidden);
    expect(glyph.findAll((n) => n.props.stroke !== undefined)[0]?.props.stroke).toBe(DOCK.light.on);
    expect(screen.queryByTestId("dock-stop-face", hidden)).toBeNull();
    expect(screen.queryByTestId("dock-veil", hidden)).toBeNull();
    expect(screen.queryByTestId("dock-waveform")).toBeNull();
    // No "Aa" on its shoulder any more.
    expect(screen.queryByTestId("dock-type")).toBeNull();

    activate(screen.getByRole("button", { name: "Record" }));
    expect(screen.getByTestId("dock-veil", hidden)).toBeOnTheScreen();
    expect(screen.getByTestId("dock-veil-blur", hidden)).toBeOnTheScreen();
    expect(screen.getByTestId("dock-stop-face", hidden)).toBeOnTheScreen();
    expect(screen.getByTestId("dock-mic-disc", hidden)).toHaveStyle({ backgroundColor: COLORS.brand });
    expect(StyleSheet.flatten(screen.getByTestId("dock-mic-disc", hidden).props.style).boxShadow).toBeUndefined();
    expect(screen.queryByTestId("dock-mic-glyph", hidden)).toBeNull();
    expect(screen.getByRole("image", { name: "Microphone level" })).toBeOnTheScreen();
    // The words as they are said: none yet on the phone, so its placeholder.
    expect(screen.getByText("Start talking")).toBeOnTheScreen();
    expect(screen.getByText("Tap to send")).toBeOnTheScreen();
    expect(rec.onLevel).toHaveBeenCalledTimes(1);

    act(() => jest.advanceTimersByTime(1_000));
    activate(screen.getByRole("button", { name: "Stop and send" }));
    expect(off).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("dock-veil", hidden)).toBeNull();
    expect(screen.queryByTestId("dock-waveform")).toBeNull();
  });

  it("keeps Home's app pages for their band: no veil there, the veil on the apps page", () => {
    const { rec } = levelRecorder();
    act(() => useHomeStore.setState({ focused: true, shown: "todo" }));
    renderDock(rec);
    activate(screen.getByRole("button", { name: "Record" }));
    expect(screen.queryByTestId("dock-veil", hidden)).toBeNull();
    expect(screen.queryByText("Tap to send")).toBeNull();
    expect(screen.getByTestId("dock-stop-face", hidden)).toBeOnTheScreen();
    act(() => useDockStore.getState().reset());
    act(() => useHomeStore.setState({ shown: null }));
    activate(screen.getByRole("button", { name: "Record" }));
    expect(screen.getByTestId("dock-veil", hidden)).toBeOnTheScreen();
    expect(screen.getByText("Tap to send")).toBeOnTheScreen();
  });
});

// The mic's own touch (`poc.html` v70 pointer handlers): the microphone opens as the finger lands; lifted before
// 0.5 s it was a tap (record on the page, tap again to send); held, the drawer rises over a dimmed page and letting go
// sends. One long press: it begins as the finger lands, starts once held MIC_HOLD_MS, and finalizes as it lifts (a
// lift before the hold fails it).
describe("Touch and hold", () => {
  function recorder() {
    return { start: jest.fn(async () => {}), finish: jest.fn(async () => {}) } satisfies DockRecorder;
  }
  type Handlers = {
    onBegin?: (e: never) => void;
    onStart?: (e: never) => void;
    onFinalize?: (e: never, ok: boolean) => void;
  };
  const mic = () => (getByGestureTestId("tab-orb") as unknown as { handlers: Handlers }).handlers;
  // Each callback hands its work back to the RN runtime (scheduleOnRN), a tick later.
  const down = () => act(() => void (mic().onBegin?.({} as never), jest.advanceTimersByTime(1)));
  const held = () => act(() => void (mic().onStart?.({} as never), jest.advanceTimersByTime(1)));
  const up = (ok = false) => act(() => void (mic().onFinalize?.({} as never, ok), jest.advanceTimersByTime(1)));

  it("is the mic's one long press, held at 0.5 s, the touch kept however far the finger goes, before the hold or after", () => {
    renderDock(recorder());
    const gesture = getByGestureTestId("tab-orb") as unknown as { config: Record<string, unknown> };
    expect(gesture.config).toMatchObject({ minDurationMs: MIC_HOLD_MS, shouldCancelWhenOutside: false });
    // RNGH ends a long press (held or not) once the finger travels past maxDist: past any distance on the screen, so
    // only lifting the finger ends it.
    const { width, height } = Dimensions.get("window");
    expect(gesture.config.maxDist).toBeGreaterThan(Math.hypot(width, height));
  });

  it("opens the microphone as the finger lands, draws nothing until it lifts, then records as a tap", () => {
    jest.useFakeTimers({ now: 10_000 });
    const rec = recorder();
    renderDock(rec);
    down();
    expect(rec.start).toHaveBeenCalledTimes(1);
    // Not yet a tap or a hold: no veil, no drawer.
    expect(screen.queryByTestId("dock-veil", hidden)).toBeNull();
    expect(screen.queryByTestId("mic-drawer")).toBeNull();
    act(() => jest.advanceTimersByTime(120));
    up();
    expect(screen.getByTestId("dock-veil", hidden)).toBeOnTheScreen();
    expect(screen.getByText("Tap to send")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Stop and send" })).toBeOnTheScreen();
    expect(rec.finish).not.toHaveBeenCalled();

    // Tap again to send.
    act(() => jest.advanceTimersByTime(2_000));
    down();
    expect(rec.finish).not.toHaveBeenCalled();
    up();
    expect(rec.finish).toHaveBeenCalledWith(true, null);
    expect(rec.start).toHaveBeenCalledTimes(1);
  });

  it("raises the drawer at the hold over a dimmed page, and sends as the finger lets go", () => {
    jest.useFakeTimers({ now: 10_000 });
    const light = jest.spyOn(haptic, "light");
    const rec = recorder();
    renderDock(rec);
    down();
    act(() => jest.advanceTimersByTime(MIC_HOLD_MS));
    held();
    const drawer = screen.getByTestId("mic-drawer");
    // It takes no touches: the finger on the mic keeps its press.
    expect(drawer.props.pointerEvents).toBe("none");
    expect(screen.getByTestId("dock-dim", hidden)).toBeOnTheScreen();
    expect(screen.queryByTestId("dock-veil", hidden)).toBeNull();
    expect(screen.queryByText("Tap to send")).toBeNull();
    expect(within(drawer).getByText("Release to send")).toBeOnTheScreen();
    expect(within(drawer).getByText("Start talking")).toBeOnTheScreen();
    expect(within(drawer).getByText("0:00")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Release to send" })).toBeOnTheScreen();
    // Held, the blue circle keeps the microphone, in white (the stop square is a tap's).
    expect(screen.getByTestId("dock-mic-disc", hidden)).toBeOnTheScreen();
    const heldGlyph = screen.getByTestId("dock-mic-glyph", hidden);
    expect(heldGlyph.findAll((n) => n.props.stroke !== undefined)[0]?.props.stroke).toBe(MIC.ink);
    // Felt as the finger lands (the microphone) and as the drawer rises.
    expect(light).toHaveBeenCalledTimes(2);
    expect(rec.finish).not.toHaveBeenCalled();

    act(() => jest.advanceTimersByTime(3_000));
    up(true);
    expect(rec.finish).toHaveBeenCalledWith(true, null);
    expect(screen.queryByTestId("mic-drawer")).toBeNull();
    expect(screen.queryByTestId("dock-dim", hidden)).toBeNull();
    expect(screen.getByRole("button", { name: "Record" })).toBeOnTheScreen();
  });

  it("without voice, opens the text field as the finger lifts", () => {
    jest.useFakeTimers();
    renderDock(null);
    down();
    expect(screen.queryByTestId("text-capture")).toBeNull();
    up();
    expect(screen.getByTestId("text-capture")).toBeOnTheScreen();
  });
});

describe("At the week's Entries limit (round 88)", () => {
  function recorder() {
    return { start: jest.fn(async () => {}), finish: jest.fn(async () => {}) } satisfies DockRecorder;
  }
  type Handlers = { onBegin?: (e: never) => void; onFinalize?: (e: never, ok: boolean) => void };
  const mic = () => (getByGestureTestId("tab-orb") as unknown as { handlers: Handlers }).handlers;
  const down = () => act(() => void (mic().onBegin?.({} as never), jest.advanceTimersByTime(1)));
  const up = () => act(() => void (mic().onFinalize?.({} as never, false), jest.advanceTimersByTime(1)));
  /** The frame the sheet waits for. */
  const frame = () => act(() => void jest.advanceTimersByTime(20));
  /** Monday's reset, three days off. */
  const resetsAt = () => new Date(Date.now() + 3 * 86_400_000).toISOString();
  const entries = (used: number, limit = 200): Usage => ({
    quota: "ingest",
    label: "Entries",
    used,
    limit,
    resetsAt: resetsAt(),
  });

  it("records as before under the limit", () => {
    mockUsage = [entries(199)];
    const rec = recorder();
    renderDock(rec);
    activate(screen.getByRole("button", { name: "Record" }));
    expect(rec.start).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("upgrade-sheet")).toBeNull();
  });

  it("says so on the mic, and a tap opens the upgrade sheet instead of recording", async () => {
    mockUsage = [entries(200)];
    const rec = recorder();
    renderDock(rec);
    const orb = screen.getByRole("button", { name: QUOTA_FULL_LABEL });
    expect(orb).toHaveProp("accessibilityHint", "Shows the plans");
    activate(orb);
    expect(rec.start).not.toHaveBeenCalled();
    expect(useDockStore.getState().phase).toBe("idle");
    // A frame later: a preview, were one open, steps aside first (no two Modals at once).
    const sheet = await screen.findByTestId("upgrade-sheet");
    expect(within(sheet).getByRole("header", { name: "Weekly limit reached" })).toBeOnTheScreen();
    expect(within(sheet).getByText("More on Monday, or upgrade for more.")).toBeOnTheScreen();
    expect(within(sheet).getByLabelText("Free, 200 a week, Current")).toBeOnTheScreen();
    expect(within(sheet).getByLabelText("Plus, 1,000 a week, RM 9.90 a month")).toBeOnTheScreen();
    expect(within(sheet).getByLabelText("Pro, Unlimited, RM 19.90 a month")).toBeOnTheScreen();
    expect(within(sheet).getByText(PLANS_NOTE)).toBeOnTheScreen();

    // Not now closes it; Upgrade closes it and says upgrades open soon.
    fireEvent.press(within(sheet).getByRole("button", { name: "Not now" }));
    expect(screen.queryByTestId("upgrade-sheet")).toBeNull();
    activate(screen.getByRole("button", { name: QUOTA_FULL_LABEL }));
    fireEvent.press(await screen.findByTestId("upgrade-sheet-upgrade"));
    expect(screen.queryByTestId("upgrade-sheet")).toBeNull();
    expect(useFlowToast.getState().message).toBe(UPGRADES_SOON);
    expect(rec.start).not.toHaveBeenCalled();
  });

  it("a hold opens the sheet as the finger lands, and its lift neither records nor types", () => {
    jest.useFakeTimers();
    mockUsage = [entries(200)];
    const rec = recorder();
    renderDock(rec);
    down();
    frame();
    expect(rec.start).not.toHaveBeenCalled();
    expect(screen.getByTestId("upgrade-sheet")).toBeOnTheScreen();
    act(() => jest.advanceTimersByTime(MIC_HOLD_MS));
    up();
    expect(rec.start).not.toHaveBeenCalled();
    expect(useDockStore.getState().phase).toBe("idle");
  });

  it("without voice, the text field doesn't open either: typed entries count too", () => {
    jest.useFakeTimers();
    mockUsage = [entries(200)];
    renderDock(null);
    down();
    up();
    frame();
    expect(screen.queryByTestId("text-capture")).toBeNull();
    expect(screen.getByTestId("upgrade-sheet")).toBeOnTheScreen();
  });

  it("records again once the week has reset, without asking first", () => {
    mockUsage = [{ ...entries(200), resetsAt: new Date(Date.now() - 1_000).toISOString() }];
    const rec = recorder();
    renderDock(rec);
    activate(screen.getByRole("button", { name: "Record" }));
    expect(rec.start).toHaveBeenCalledTimes(1);
  });

  it("draws one short Weekly limit reached card for every capture the quota held back, refused here and now, whatever the count says", async () => {
    jest.useFakeTimers();
    // The phone's count says there is room (it was behind, or the server's limit changed): the server's word decides.
    mockUsage = [entries(12)];
    const held = (key: string, late = false): CaptureCard => ({
      key,
      kind: "voice",
      heard: "",
      state: "sending",
      waiting: "limited",
      quota: true,
      error: "You've used this week's Entries quota. It resets Monday.",
      createdAt: 0,
      ...(late ? { late } : {}),
    });
    mockCards = [held("a"), held("b"), held("c")];
    const { unmount } = renderDock(recorder());
    expect(screen.getAllByText("Weekly limit reached")).toHaveLength(1);
    expect(screen.queryByText("Waiting to send")).toBeNull();
    expect(screen.queryByText(WAITING_NOTE)).toBeNull();
    expect(screen.queryByText("You've used this week's Entries quota. It resets Monday.")).toBeNull();
    // Upgrade opens the sheet and puts the cards away; their entries stay on the phone for the reset.
    fireEvent.press(screen.getByTestId("job-card-quota-upgrade"));
    act(() => jest.advanceTimersByTime(50));
    expect(screen.getByTestId("upgrade-sheet")).toBeOnTheScreen();
    expect(mockQueue.dismiss.mock.calls.map(([key]) => key)).toEqual(["a", "b", "c"]);
    unmount();

    // Left alone, it goes as an ended card does.
    mockQueue.dismiss.mockClear();
    mockCards = [held("e")];
    const again = renderDock(recorder());
    act(() => jest.advanceTimersByTime(FAILED_STAY_MS - 1));
    expect(mockQueue.dismiss).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(mockQueue.dismiss.mock.calls.map(([key]) => key)).toEqual(["e"]);
    again.unmount();

    // Reported on a later visit: they wait silently.
    mockCards = [held("d", true)];
    renderDock(recorder());
    expect(screen.queryByTestId("job-card-quota")).toBeNull();
    expect(screen.queryByText("Waiting to send")).toBeNull();
  });

  it("leaves a wait for the minute's burst as it was while the week has room", () => {
    mockUsage = [entries(12)];
    mockCards = [
      {
        key: "b",
        kind: "text",
        heard: "kopi",
        state: "sending",
        waiting: "limited",
        error: "Too many entries.",
        createdAt: 0,
      },
    ];
    renderDock(recorder());
    expect(screen.getByText("Waiting to send")).toBeOnTheScreen();
    expect(screen.queryByTestId("job-card-quota")).toBeNull();
  });
});

describe("Recording surface, continued", () => {
  function levelRecorder() {
    const rec = {
      start: jest.fn(async () => {}),
      finish: jest.fn(async () => {}),
      onLevel: jest.fn(() => () => {}),
    } satisfies DockRecorder;
    return { rec };
  }

  it("veils with an opaque wash, no blur, under Reduce Transparency", () => {
    mockReduceTransparency = true;
    const { rec } = levelRecorder();
    renderDock(rec);
    activate(screen.getByRole("button", { name: "Record" }));
    expect(screen.getByTestId("dock-veil", hidden)).toBeOnTheScreen();
    expect(screen.queryByTestId("dock-veil-blur", hidden)).toBeNull();
  });

  it("taps start and stop with a light haptic, and a microphone failure with an error one", async () => {
    jest.useFakeTimers({ now: 10_000 });
    const light = jest.spyOn(haptic, "light");
    const error = jest.spyOn(haptic, "error");
    const { rec } = levelRecorder();
    renderDock(rec);
    activate(screen.getByRole("button", { name: "Record" }));
    expect(light).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(1_000));
    activate(screen.getByRole("button", { name: "Stop and send" }));
    expect(light).toHaveBeenCalledTimes(2);
    expect(error).not.toHaveBeenCalled();

    rec.start.mockRejectedValueOnce(new Error("allow it in Settings to record"));
    await act(async () => activate(screen.getByRole("button", { name: "Record" })));
    expect(error).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Microphone unavailable: allow it in Settings to record")).toBeOnTheScreen();
  });

  it("records with the phone's own recorder and files the WAV into the open app", async () => {
    jest.useFakeTimers({ now: 10_000 });
    useDockTargetStore.setState({ appId: "app-1" });
    renderPlatformDock();
    await act(async () => activate(screen.getByRole("button", { name: "Record" })));
    expect(Audio.setAudioModeAsync).toHaveBeenCalledWith(expect.objectContaining({ allowsRecording: true }));
    const native = (Audio as unknown as { __recorder: { record: jest.Mock } }).__recorder;
    expect(native.record).toHaveBeenCalledTimes(1);

    await act(async () => jest.advanceTimersByTime(1_500));
    await act(async () => activate(screen.getByRole("button", { name: "Stop and send" })));
    expect(mockQueue.submit).toHaveBeenCalledWith({
      kind: "voice",
      file: { uri: expect.stringMatching(/\.wav$/), type: "audio/wav" },
      appId: "app-1",
    });
    expect(Audio.setAudioModeAsync).toHaveBeenLastCalledWith(expect.objectContaining({ allowsRecording: false }));
  });
});

describe("In each scheme (Settings › Appearance)", () => {
  afterEach(() => act(() => setAppearance("system")));

  function renderThemed(recorder: DockRecorder | null) {
    return render(
      <ThemeInkProvider>
        <DockProvider recorder={recorder}>
          <DockVeil />
          <DockOrb />
          <DockOverlay />
        </DockProvider>
      </ThemeInkProvider>,
      { wrapper: Wrapper },
    );
  }

  it.each(["light", "dark"] as const)("draws the mic at rest in the dock's ink, %s", (scheme) => {
    act(() => setAppearance(scheme));
    renderThemed(null);
    const glyph = screen.getByTestId("dock-mic-glyph", hidden);
    // `--dock-on`: #0a0a0a light, #f4f4f5 dark, never the brand blue.
    expect(glyph.findAll((n) => n.props.stroke !== undefined)[0]?.props.stroke).toBe(
      scheme === "dark" ? "#f4f4f5" : "#0a0a0a",
    );
    expect(DOCK[scheme].on).toBe(scheme === "dark" ? "#f4f4f5" : "#0a0a0a");
  });

  it.each(["light", "dark"] as const)(
    "draws the upgrade sheet on the page's greys and inks, %s (round 88)",
    async (scheme) => {
      act(() => setAppearance(scheme));
      const t = THEME[scheme];
      const resetsAt = new Date(Date.now() + 86_400_000).toISOString();
      mockUsage = [{ quota: "ingest", label: "Entries", used: 200, limit: 200, resetsAt }];
      renderThemed(null);
      activate(screen.getByRole("button", { name: QUOTA_FULL_LABEL }));
      // `.list` on the surface with the line between `.q-plan`s; the name 600 16/22 ink over its allowance 400 14/20
      // ink-3; the price 500 15/20 ink-2, Free's "Current" in ink-3; `.q-note` 13/18 ink-3.
      const free = await screen.findByTestId("upgrade-plan-Free");
      expect(screen.getByTestId("upgrade-plans")).toHaveStyle({
        backgroundColor: t.ink.surface,
        borderRadius: 20,
        paddingHorizontal: 16,
      });
      expect(free).toHaveStyle({ minHeight: 56, borderBottomWidth: 1, borderBottomColor: t.ink.line });
      expect(screen.getByTestId("upgrade-plan-Pro")).not.toHaveStyle({ borderBottomWidth: 1 });
      expect(within(free).getByText("Free")).toHaveStyle({ fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22 });
      expect(within(free).getByText("200 a week")).toHaveStyle({ fontSize: 14, lineHeight: 20 });
      expect(within(free).getByText("Current")).toHaveStyle({ fontFamily: FONTS.medium, fontSize: 15 });
      expect(screen.getByText("RM 9.90 a month")).toHaveStyle({ color: t.ink.ink2 });
      expect(screen.getByText(PLANS_NOTE)).toHaveStyle({ fontSize: 13, lineHeight: 18 });
      // Upgrade in the brand, Not now the default grey button (44, corners 14, the surface, ink words 500 16/22).
      expect(screen.getByTestId("upgrade-sheet-upgrade")).toHaveStyle({ height: 52, backgroundColor: COLORS.brand });
      expect(screen.getByTestId("upgrade-sheet-later")).toHaveStyle({
        minHeight: 44,
        borderRadius: 14,
        backgroundColor: t.ink.surface,
      });
    },
  );

  it.each(["light", "dark"] as const)("veils the page in its own colour and draws the voice in ink, %s", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    const rec = { start: jest.fn(async () => {}), finish: jest.fn(async () => {}), onLevel: jest.fn(() => () => {}) };
    renderThemed(rec);
    activate(screen.getByRole("button", { name: "Record" }));
    // Board `.mic-veil`: the page's colour over the blur, never a white sheet on the dark page.
    expect(screen.UNSAFE_getByType(BlurView).props.tint).toBe(scheme);
    const wash = StyleSheet.flatten(screen.getByTestId("dock-veil-wash", hidden).props.style).backgroundColor;
    expect(wash).toBe(scheme === "dark" ? "rgba(18, 18, 20, 0.7)" : "rgba(255, 255, 255, 0.7)");
    // `.mic-float .mic-live:empty`: the placeholder in the icons' grey (--ink-3i).
    expect(screen.getByTestId("mic-live")).toHaveStyle({ color: t.ink.ink3 });
  });

  it.each(["light", "dark"] as const)("draws the text field on the page's colours, %s", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    renderThemed(null);
    activate(screen.getByRole("button", { name: "Capture" }));
    expect(screen.getByTestId("text-capture")).toHaveStyle({ backgroundColor: t.ink.bg, borderColor: t.ink.line });
    const input = screen.getByTestId("text-capture-input");
    expect(input.props.placeholderTextColor).toBe(t.placeholder);
    expect(input.props.keyboardAppearance).toBe(t.keyboard);
    expect(input).toHaveStyle({ color: t.ink.ink });
    // Send's strong fill: the near-black accent on white, the page's ink on the dark page (the accent would vanish).
    expect(screen.getByTestId("text-capture-send")).toHaveStyle({
      backgroundColor: scheme === "dark" ? t.ink.ink : COLORS.accent,
    });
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
    expect(cardStatus(card({ stage: "filing", stageDetail: { table: "Expenses" } }))).toBe("Choosing where to save");
    // Routed to its app and not saved yet: still working, never "Saved".
    expect(cardStatus(card({ stage: "routed", stageDetail: { app: "Money" } }))).toBe("Saving to Money");
    expect(cardStatus(card({ state: "filed" }))).toBe("Saved");
    expect(cardStatus(card({ state: "failed" }))).toBe("Couldn't save");
    expect(cardTitle(card({}))).toBe("“nasi lemak”");
  });

  it("a change says the table it changed, and never flies or glides into an app (round 76)", () => {
    const change = {
      recordId: "rec-1",
      name: "Chicken rice",
      collectionId: "c",
      table: "Expenses",
      app: "Expenses",
      appSlug: "expenses",
      before: { amount: 12 },
      after: { amount: 15 },
      applied: true,
    };
    const filed = card({
      state: "filed",
      result: { capture: { entries: [] }, changed: change } as unknown as CaptureCard["result"],
    });
    expect(cardStatus(filed)).toBe("Changed in Expenses");
    expect(cardAppSlug(filed)).toBeNull();
    expect(
      cardAppSlug(
        card({
          stage: "saving",
          stageDetail: { table: "Expenses", app: "Expenses", appSlug: "expenses" },
          recordId: "rec-1",
        }),
      ),
    ).toBeNull();
  });

  it("on Notifications a saved card fades where it is and a toast names where it went (round 75)", () => {
    jest.useFakeTimers();
    const onDismiss = jest.fn();
    const saved = card({
      key: "s",
      state: "filed",
      result: {
        capture: { entries: [] },
        collection: { label: "Personal", appSlug: "todo" },
      } as unknown as CaptureCard["result"],
    });
    render(<JobCardStack cards={[saved]} onDismiss={onDismiss} stay />);
    act(() => jest.advanceTimersByTime(FINISH_MS));
    act(() => jest.advanceTimersByTime(FILED_REST_MS));
    expect(useFlowToast.getState().message).toBe("Saved to Personal");
    act(() => jest.advanceTimersByTime(1_000));
    expect(onDismiss).toHaveBeenCalledWith("s");
    useFlowToast.getState().clear();
  });

  it("says what a card waiting on the person needs, never that it failed", () => {
    const warning = jest.spyOn(haptic, "warning");
    const error = jest.spyOn(haptic, "error");
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    const choose = card({ key: "c", state: "failed", held: true, needs: "choose", error: NEEDS_NOTICE });
    const details = card({ key: "d", state: "failed", needs: "details", error: NEEDS_NOTICE });
    expect(cardStatus(choose)).toBe("Choose where to save");
    expect(cardStatus(details)).toBe("Add details");
    render(<JobCardStack cards={[choose, details]} onDismiss={() => {}} />);
    expect(screen.getByTestId("job-card-body-c")).toHaveAccessibleName(
      `“nasi lemak”. Choose where to save. ${NEEDS_NOTICE}`,
    );
    expect(screen.getByTestId("job-card-body-d")).toHaveAccessibleName(`“nasi lemak”. Add details. ${NEEDS_NOTICE}`);
    expect(screen.queryByText(/Couldn't save|confirm|held/i)).toBeNull();
    // Felt as a nudge, not an error.
    expect(warning).toHaveBeenCalledTimes(2);
    expect(error).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith(`Choose where to save. ${NEEDS_NOTICE}`);
    warning.mockRestore();
    error.mockRestore();
    announce.mockRestore();
  });

  it("says Discarded, quietly, once the person throws a held entry away: no failure, no reason, no second haptic", () => {
    const warning = jest.spyOn(haptic, "warning");
    const error = jest.spyOn(haptic, "error");
    const held = card({ key: "x", state: "failed", held: true, needs: "choose", error: NEEDS_NOTICE });
    const view = render(<JobCardStack cards={[held]} onDismiss={() => {}} />);
    expect(warning).toHaveBeenCalledTimes(1);
    // Discarded in the held sheet: the queue reads the capture again and settles the same card.
    const discarded = card({ key: "x", state: "failed", held: false, discarded: true });
    view.rerender(<JobCardStack cards={[discarded]} onDismiss={() => {}} />);
    expect(cardStatus(discarded)).toBe("Discarded");
    const body = screen.getByTestId("job-card-body-x");
    expect(body).toHaveAccessibleName("“nasi lemak”. Discarded");
    expect(within(body).getByText("Discarded")).toBeOnTheScreen();
    expect(screen.queryByText(/Couldn't save|not saved|Notifications/)).toBeNull();
    // A dash, as its Notifications row has it, never the failure's crossed circle.
    const marks = within(body)
      .UNSAFE_getAllByType(HugeiconsIcon)
      .map((i) => i.props.icon);
    expect(marks).toEqual([MinusSignIcon]);
    expect(marks).not.toContain(CancelCircleIcon);
    // The Discard button played the one haptic for it.
    expect(error).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledTimes(1);
    warning.mockRestore();
    error.mockRestore();
  });

  it("the mic only adds: a capture meant to change something says so in full, felt as a warning", () => {
    const warning = jest.spyOn(haptic, "warning");
    const error = jest.spyOn(haptic, "error");
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    const capture = {
      id: "cap-1",
      status: "failed",
      decision: { editRefused: { p: 0.92 } },
      entries: [],
      collectionId: null,
      error: EDIT_REFUSED,
    };
    const refused = card({
      key: "r",
      heard: "delete yesterday's coffee",
      state: "failed",
      error: EDIT_REFUSED,
      result: { capture, outcome: "edit_refused" } as unknown as CaptureCard["result"],
    });
    expect(cardStatus(refused)).toBe("The mic only adds. To change something, open it and edit it.");
    render(<JobCardStack cards={[refused]} onDismiss={() => {}} />);
    const body = screen.getByTestId("job-card-body-r");
    // Said once, in its own words: no "Couldn't save", and the reason isn't repeated under it.
    expect(body).toHaveAccessibleName(`“delete yesterday's coffee”. ${EDIT_REFUSED}`);
    expect(within(body).getAllByText(EDIT_REFUSED)).toHaveLength(1);
    expect(screen.queryByText(/Couldn't save/)).toBeNull();
    // Felt as a warning, never an error, and announced once.
    expect(warning).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    expect(announce).toHaveBeenCalledWith(EDIT_REFUSED);
    warning.mockRestore();
    error.mockRestore();
    announce.mockRestore();
  });

  it("titles a saved card by its entry", () => {
    const result = {
      capture: { entries: [{ item: "nasi lemak", amount: 5 }] },
      collection: { label: "Expenses", fields: [{ key: "item", type: "text" }] },
    } as unknown as CaptureCard["result"];
    expect(cardTitle(card({ state: "filed", result }))).toBe("nasi lemak");
    expect(cardStatus(card({ state: "filed", result }))).toBe("Saved to Expenses");
  });

  it("reads as one element that says every line it shows", () => {
    const waiting = card({ key: "w", heard: "kopi o", state: "sending", waiting: "offline" });
    expect(cardLabel(waiting, cardTitle(waiting), cardStatus(waiting))).toBe(
      `“kopi o”. Waiting for a connection. ${WAITING_NOTE}`,
    );
    const late = card({ key: "l", state: "failed", error: "Nothing heard", late: true });
    expect(cardLabel(late, null, cardStatus(late))).toBe(`Couldn't save. Nothing heard. ${LATE_NOTE}`);
    render(<JobCardStack cards={[waiting]} onDismiss={() => {}} />);
    expect(screen.getByLabelText(new RegExp(WAITING_NOTE.replace(/[.;]/g, "\\$&")))).toBeOnTheScreen();
  });

  it("clears a filed card after its rest and a failure after 8 s, newest three shown", () => {
    jest.useFakeTimers();
    const onDismiss = jest.fn();
    const cards = [
      card({ key: "old" }),
      card({ key: "a", state: "filed" }),
      card({ key: "b", state: "failed", error: "Nothing was heard." }),
      card({ key: "d", state: "sending", waiting: "offline" }),
    ];
    render(<JobCardStack cards={cards} onDismiss={onDismiss} />);
    expect(screen.queryByTestId("job-card-old")).toBeNull();
    expect(screen.getByText("Nothing was heard.")).toBeOnTheScreen();
    expect(screen.getByText("Waiting for a connection")).toBeOnTheScreen();
    // Saved: the bar runs to the end and turns green, rests, then the card goes.
    act(() => jest.advanceTimersByTime(FINISH_MS));
    act(() => jest.advanceTimersByTime(FILED_REST_MS));
    expect(onDismiss).toHaveBeenCalledWith("a");
    expect(onDismiss).not.toHaveBeenCalledWith("b");
    act(() => jest.advanceTimersByTime(FAILED_STAY_MS - FILED_REST_MS - FINISH_MS));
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

  it("reads a card as one summary and keeps its Dismiss button a separate, reachable element", () => {
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    const cards = [
      card({ key: "w", state: "sending", waiting: "offline" }),
      card({ key: "f", state: "failed", error: "Too quiet to hear." }),
    ];
    render(<JobCardStack cards={cards} onDismiss={() => {}} />);
    const body = screen.getByTestId("job-card-body-w");
    expect(body.props.accessible).toBe(true);
    expect(body.props.accessibilityLabel).toContain("Waiting for a connection");
    expect(body.props.accessibilityLabel).toContain("Kept on this phone");
    // The button is not inside the accessible summary, so VoiceOver can focus it.
    const dismiss = screen.getByTestId("job-card-dismiss-w");
    let node = dismiss.parent;
    while (node) {
      expect(node.props.testID).not.toBe("job-card-body-w");
      node = node.parent;
    }
    // iOS has no live regions: the outcome is announced once, with the haptic.
    expect(announce).toHaveBeenCalledWith("Couldn't save. Too quiet to hear.");
    announce.mockRestore();
  });

  it("leads with what was said and a percentage over the wave bar, its stage words under the checkpoints", () => {
    const working = card({ key: "p", heard: "Call the dentist tomorrow at 10am", stage: "understanding" });
    render(<JobCardStack cards={[working]} onDismiss={() => {}} />);
    expect(screen.getByText("Call the dentist tomorrow at 10am")).toBeOnTheScreen();
    expect(screen.getByTestId("capture-card-pct")).toHaveTextContent(/^\d+%$/);
    fireEvent(screen.getByTestId("capture-card-wave", hidden), "layout", { nativeEvent: { layout: { width: 324 } } });
    expect(screen.getByTestId("capture-card-bar", hidden)).toBeOnTheScreen();
    // Sending is done; Understanding works; Saving is to come.
    expect(within(screen.getByTestId("capture-card-stage-0", hidden)).getByText("Sent", hidden)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId("capture-card-stage-1", hidden)).getByText("Understanding", hidden),
    ).toBeOnTheScreen();
    expect(within(screen.getByTestId("capture-card-stage-2", hidden)).getByText("Saving", hidden)).toBeOnTheScreen();
    // VoiceOver hears the real step in full.
    expect(screen.getByTestId("job-card-body-p")).toHaveAccessibleName(
      "“Call the dentist tomorrow at 10am”. Understanding what you want",
    );
  });

  it("before the words are heard, says what it is; once saved, every stage is done at 100%", () => {
    jest.useFakeTimers();
    const view = render(
      <JobCardStack cards={[card({ key: "v", kind: "voice", heard: "", state: "sending" })]} onDismiss={() => {}} />,
    );
    expect(screen.getByText("Recording")).toBeOnTheScreen();
    expect(within(screen.getByTestId("capture-card-stage-0", hidden)).getByText("Sending", hidden)).toBeOnTheScreen();
    view.rerender(
      <JobCardStack cards={[card({ key: "v", kind: "voice", heard: "kopi", state: "filed" })]} onDismiss={() => {}} />,
    );
    act(() => jest.advanceTimersByTime(FINISH_MS));
    expect(screen.getByTestId("capture-card-pct")).toHaveTextContent("100%");
    expect(within(screen.getByTestId("capture-card-stage-2", hidden)).getByText("Saved", hidden)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId("capture-card-stage-1", hidden)).getByText("Understood", hidden),
    ).toBeOnTheScreen();
  });

  it("has no sticker on its title row (round 68): what was said, regular, then the percentage; green once saved", () => {
    jest.useFakeTimers();
    const view = render(
      <JobCardStack cards={[card({ key: "m", state: "sending", heard: "kopi" })]} onDismiss={() => {}} />,
    );
    expect(screen.queryByTestId("capture-card-mark", hidden)).toBeNull();
    expect(screen.getByText("kopi")).toHaveStyle({ fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22 });
    expect(screen.getByTestId("capture-card-pct")).toHaveStyle({ fontFamily: FONTS.semibold, minWidth: 48 });
    view.rerender(<JobCardStack cards={[card({ key: "m", state: "filed", heard: "kopi" })]} onDismiss={() => {}} />);
    act(() => jest.advanceTimersByTime(FINISH_MS));
    expect(screen.getByTestId("capture-card-pct")).toHaveStyle({ color: CAPTURE_CARD.light.okInk });
  });

  it("is padded 16 16 12 with 24 corners (round 68), the bar's caps on the 16 pt edges", () => {
    render(<JobCardStack cards={[card({ key: "pad" })]} onDismiss={() => {}} />);
    expect(screen.getByTestId("job-card-pad")).toHaveStyle({
      paddingTop: 16,
      paddingBottom: 12,
      paddingHorizontal: 16,
      borderRadius: 24,
    });
    // The wave starts half its 10 pt stroke in, so its round cap meets the 16 pt edge.
    expect(wavePoints(320)[0].x).toBe(5);
    expect(wavePoints(320).at(-1)?.x).toBeCloseTo(315, 6);
  });

  // Round 96 (founder: "this has no grey outline, but has very light shadows. i believe it shuold have an outline"): a
  // 1 px outline in the board's strong line, #d4d4d8 (#3d3d43 in dark), the soft lift kept.
  it("has a 1 px grey outline over its soft shadow, in light and dark (round 96)", () => {
    expect(CAPTURE_CARD.light.edge).toBe("#d4d4d8");
    expect(CAPTURE_CARD.dark.edge).toBe("#3d3d43");
    expect(captureCardShadow("#d4d4d8")).toBe("0 16px 40px rgba(0, 0, 0, 0.14), 0 0 0 1px #d4d4d8");
    render(<JobCardStack cards={[card({ key: "edge" })]} onDismiss={() => {}} />);
    expect(StyleSheet.flatten(screen.getByTestId("job-card-edge").props.style).boxShadow).toBe(
      captureCardShadow(CAPTURE_CARD.light.edge),
    );
  });

  it("leaves out a change's card while its preview is open and draws it (once, in the sheet), back here once it closes", () => {
    mockCards = [card({ key: "x" }), card({ key: "v", recordId: "rec-1" } as Partial<CaptureCard>)];
    renderDock();
    expect(screen.getByTestId("job-card-v")).toBeOnTheScreen();
    act(() => useAimedPreviews.getState().add("rec-1"));
    expect(screen.queryByTestId("job-card-v")).toBeNull();
    expect(screen.getByTestId("job-card-x")).toBeOnTheScreen();
    act(() => useAimedPreviews.getState().remove("rec-1"));
    expect(screen.getByTestId("job-card-v")).toBeOnTheScreen();
  });

  it("hides the cards while typing", () => {
    mockCards = [card({ key: "x" })];
    renderDock();
    expect(screen.getByTestId("job-card-x")).toBeOnTheScreen();
    activate(screen.getByRole("button", { name: "Capture" }));
    expect(screen.queryByTestId("job-card-x")).toBeNull();
  });
});
