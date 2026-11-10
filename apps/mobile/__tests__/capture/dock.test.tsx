import CancelCircleIcon from "@hugeicons/core-free-icons/CancelCircleIcon";
import MinusSignIcon from "@hugeicons/core-free-icons/MinusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import * as Audio from "expo-audio";
import { AccessibilityInfo, AppState, BackHandler } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { EDIT_REFUSED } from "@storelah/shared/capture/held-reason";
import { NEEDS_NOTICE, type CaptureCard } from "@storelah/shared/capture/queue-core";

import { DockOrb, DockOverlay, DockProvider, type DockRecorder } from "@/features/capture/Dock";
import {
  JobCardStack,
  LATE_NOTE,
  WAITING_NOTE,
  cardLabel,
  cardStatus,
  cardTitle,
} from "@/features/capture/JobCardStack";
import { DockVeil } from "@/features/capture/Veil";
import { askingForMicrophone, ensureMicrophone } from "@/features/capture/microphone";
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
  mockReduceTransparency = false;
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

  it("draws the live glass orb, and while recording veils the page and shows the waveform over it", () => {
    jest.useFakeTimers({ now: 10_000 });
    const { rec, off } = levelRecorder();
    renderDock(rec);
    expect(screen.getByTestId("glass-orb", hidden)).toBeOnTheScreen();
    expect(screen.queryByTestId("dock-veil", hidden)).toBeNull();
    expect(screen.queryByTestId("dock-waveform")).toBeNull();

    activate(screen.getByRole("button", { name: "Record" }));
    expect(screen.getByTestId("dock-veil", hidden)).toBeOnTheScreen();
    expect(screen.getByTestId("dock-veil-blur", hidden)).toBeOnTheScreen();
    expect(screen.getByRole("image", { name: "Microphone level" })).toBeOnTheScreen();
    expect(screen.getByText("Tap to send")).toBeOnTheScreen();
    expect(rec.onLevel).toHaveBeenCalledTimes(1);

    act(() => jest.advanceTimersByTime(1_000));
    activate(screen.getByRole("button", { name: "Stop and send" }));
    expect(off).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("dock-veil", hidden)).toBeNull();
    expect(screen.queryByTestId("dock-waveform")).toBeNull();
  });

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

  it("hides the cards while typing", () => {
    mockCards = [card({ key: "x" })];
    renderDock();
    expect(screen.getByTestId("job-card-x")).toBeOnTheScreen();
    activate(screen.getByRole("button", { name: "Type instead" }));
    expect(screen.queryByTestId("job-card-x")).toBeNull();
  });
});
