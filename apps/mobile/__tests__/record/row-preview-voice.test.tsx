// "Edit by voice" on a row's preview (round 76; features/capture/ChangeByVoice.tsx) and the roll a change gives the
// values it moved (features/capture/change-wash.tsx, ui/RollText.tsx; round 94, no colour flash): the foot's first
// button, beside Edit (round 81), runs the dock's own recording aimed at the entry, turning blue and reading "Send"; a
// second tap sends it with the entry, closing the preview throws it away, and only what changed rolls. One owner at a time over the preview's Modal: recording, one
// voice above the dock (never in the card, never again under the Modal) and the dock's mic sending too; sent, the
// change's one card; refused, its words on that card.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { useState, type ReactNode } from "react";
import { AppState, BackHandler, Dimensions } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { CHANGE_REFUSED } from "@storelah/shared/capture/held-reason";
import type { CaptureCard } from "@storelah/shared/capture/queue-core";
import { mixHex } from "@storelah/shared/theme/chart";

import { useAimedPreviews } from "@/features/capture/aimed-previews";
import { ChangeByVoiceLayer, useRecordingChange } from "@/features/capture/ChangeByVoice";
import { changedSlots, previewRoll } from "@/features/capture/change-wash";
import type { Usage } from "@/features/capture/quota";
import { useUpgradeSheet } from "@/features/capture/UpgradeSheet";
import { DockOrb, DockOverlay, DockProvider, type DockRecorder } from "@/features/capture/Dock";
import { DockVeil } from "@/features/capture/Veil";
import { DOCK_HEIGHT, dockBottom, MIC_OFFSET, ORB_SIZE } from "@/features/shell/FloatingTabBar";
import { DrawerShell } from "@/features/setup/Drawer";
import type { RowViewModel } from "@/features/record/preview";
import { RowPreview } from "@/features/record/RowPreview";
import { DOUBLE_TAP_MS, useDockStore } from "@/store/dock";
import { useDockTargetStore } from "@/store/dock-target";
import { useHomeStore } from "@/store/home";
import { setAppearance } from "@/ui/appearance";
import { haptic } from "@/ui/haptics";
import { ON_BRAND, SPACE, THEME, ThemeInkProvider } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
let mockSession = "ready";
let mockUsage: Usage[] = [];
jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: mockSession, me: { user: { id: "user-a" }, usage: mockUsage } }),
}));
const mockQueue = { submit: jest.fn(async () => {}), dismiss: jest.fn() };
let mockCards: CaptureCard[] = [];
jest.mock("@/features/capture/queue", () => ({
  useCaptureQueue: () => mockQueue,
  useCaptureCards: () => mockCards,
  onCaptureChanged: () => () => {},
}));
jest.mock("@/features/capture/transport", () => ({ warmCapture: jest.fn() }));
jest.mock("@/features/shell/useReduceTransparency", () => ({ useReduceTransparency: () => false }));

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
  // Round 97: one badge, the category; the day is under View info.
  badges: [{ label: "Category", text: "Food", late: false }],
  more: [{ label: "Day", text: "Today", late: false }],
};

const recorder = () => ({ start: jest.fn(async () => {}), finish: jest.fn(async () => {}) }) satisfies DockRecorder;

function Preview({ voice = "rec-1", layer = true }: { voice?: string; layer?: boolean }) {
  return (
    <>
      <RowPreview
        model={model}
        app="Expenses"
        templateSlug="expenses"
        more={false}
        onMore={() => {}}
        onClose={() => {}}
        expand={{ label: "Open in Expenses", onPress: () => {} }}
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
  mockUsage = [];
  useUpgradeSheet.setState({ open: false, aside: null });
  mockCards = [];
  useDockStore.getState().reset();
  useDockTargetStore.setState({ appId: null, change: null, changing: null });
  useHomeStore.setState({ focused: false, shown: null });
});

describe("the preview's mic", () => {
  it("is the foot's one round pill, Edit, and is not there without a dock above, or for a read-only session", () => {
    const { unmount } = render(<Preview />, { wrapper: Wrapper });
    expect(screen.queryByRole("button", { name: "Edit by voice" })).toBeNull();
    unmount();

    render(
      <DockProvider recorder={recorder()}>
        <Preview />
      </DockProvider>,
      { wrapper: Wrapper },
    );
    // Rounds 92 and 93: the foot's one button, heard as "Edit by voice", reading "Edit": a round pill in the app's grey,
    // 14 in before the mic and 18 after its words; no manual Edit (Expand, beside Close, is that).
    expect(screen.getByRole("button", { name: "Edit by voice" })).toBeOnTheScreen();
    expect(screen.queryByTestId("row-preview-edit")).toBeNull();
    const voice = screen.getByTestId("row-preview-voice");
    expect(voice).toHaveStyle({
      backgroundColor: THEME.light.ink.surface,
      minHeight: 44,
      borderRadius: 22,
      paddingLeft: 14,
      paddingRight: 18,
    });
    expect(within(voice).getByText("Edit")).toHaveStyle({ color: THEME.light.ink.ink, fontSize: 16 });
    // Expand, 12 left of Close in the same grey square (round 93).
    expect(screen.getByRole("button", { name: "Open in Expenses" })).toHaveProp("testID", "row-preview-expand");
    expect(screen.getByTestId("row-preview-expand")).toHaveStyle({ width: 32, height: 32, borderRadius: 10 });
    // Round 97 ("shouldnt view info be placed on the bottom right?"): View info ends the foot's row, the mic leading,
    // both on the row's middle.
    const foot = screen.getByTestId("row-preview-foot");
    expect(foot).toHaveStyle({ flexDirection: "row", alignItems: "center" });
    expect(within(foot).getByTestId("row-preview-voice")).toBeTruthy();
    expect(within(foot).getByTestId("row-preview-more")).toHaveStyle({ marginLeft: "auto", alignSelf: "center" });
  });

  it("is hidden for a read-only session", () => {
    mockSession = "readOnly";
    render(
      <DockProvider recorder={recorder()}>
        <Preview />
      </DockProvider>,
      { wrapper: Wrapper },
    );
    expect(screen.queryByRole("button", { name: "Edit by voice" })).toBeNull();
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
    fireEvent.press(screen.getByRole("button", { name: "Edit by voice" }));
    expect(rec.start).toHaveBeenCalledTimes(1);
    expect(useDockStore.getState().phase).toBe("recording");
    // The button turns brand blue and reads "Send" (what it does next in its hint), the mic a white stop square, and
    // the waveform shows over the sheet.
    expect(screen.getByRole("button", { name: "Send" })).toHaveProp(
      "accessibilityHint",
      "Stops recording and sends the change",
    );
    const sending = screen.getByTestId("row-preview-voice");
    expect(sending).toHaveStyle({ backgroundColor: THEME.light.brand });
    expect(within(sending).getByText("Send")).toHaveStyle({ color: ON_BRAND });
    expect(screen.getByTestId("row-preview-voice-stop")).toHaveStyle({
      width: 12,
      height: 12,
      borderRadius: 3,
      backgroundColor: ON_BRAND,
    });
    expect(screen.getByTestId("row-preview-voice-layer")).toBeOnTheScreen();
    // One recording only: the dock's next one files as usual.
    expect(useDockTargetStore.getState().change).toBeNull();

    act(() => jest.advanceTimersByTime(DOUBLE_TAP_MS + 10));
    fireEvent.press(screen.getByRole("button", { name: "Send" }));
    expect(rec.finish).toHaveBeenCalledWith(true, null, "rec-1");
    expect(useDockStore.getState().phase).toBe("idle");
    expect(screen.getByRole("button", { name: "Edit by voice" })).toBeOnTheScreen();
  });

  it("at the week's Entries limit records nothing: its preview steps aside for the dock's upgrade sheet (round 88)", async () => {
    const resetsAt = new Date(Date.now() + 86_400_000).toISOString();
    mockUsage = [{ quota: "ingest", label: "Entries", used: 200, limit: 200, resetsAt }];
    const error = jest.spyOn(haptic, "error");
    const rec = recorder();
    render(
      <DockProvider recorder={rec}>
        <Preview />
        <DockOverlay />
      </DockProvider>,
      { wrapper: Wrapper },
    );
    const voice = screen.getByRole("button", { name: "Edit by voice" });
    expect(voice).toHaveProp("accessibilityHint", "This week's entries are used");
    fireEvent.press(voice);
    expect(rec.start).not.toHaveBeenCalled();
    expect(useDockStore.getState().phase).toBe("idle");
    expect(useDockTargetStore.getState().change).toBeNull();
    // Its preview is the one that steps aside (RowDrawer reads it); the sheet is the dock's, never inside the preview.
    expect(useUpgradeSheet.getState()).toEqual({ open: true, aside: "rec-1" });
    await screen.findByTestId("upgrade-sheet");
    expect(within(screen.getByTestId("dock-overlay")).getByTestId("upgrade-sheet")).toBeOnTheScreen();
    expect(screen.getAllByTestId("upgrade-sheet")).toHaveLength(1);
    // The sheet says why: no buzz.
    expect(error).not.toHaveBeenCalled();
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
    fireEvent.press(screen.getByRole("button", { name: "Edit by voice" }));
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

describe("the roll of a change (round 94: no colour flash)", () => {
  it("rolls only the values a change moved, from what they read before, with no wash", () => {
    const before: RowViewModel = {
      ...model,
      amount: "RM 12.00",
      badges: [{ label: "Category", text: "Food", late: false }],
      more: [{ label: "Day", text: "Yesterday", late: false }],
    };
    // Round 97: what View info holds counts too (RowDrawer opens it to show the change).
    const slots = changedSlots(model, before);
    expect([...slots].sort()).toEqual(["amount", "more:Day"]);
    render(
      <RowPreview
        model={model}
        app="Expenses"
        templateSlug="expenses"
        more
        onMore={() => {}}
        onClose={() => {}}
        roll={previewRoll({ recordId: "rec-1", before: {}, at: 1 }, model, () => before)}
      />,
      {
        wrapper: Wrapper,
      },
    );
    // The amount rolls (one box read as its new words, the digits that changed sliding: 12 to 15, only the 2 to 5).
    const amount = screen.getByTestId("row-preview-amount");
    expect(amount.props.accessibilityLabel).toBe("RM 15.00");
    expect(within(amount).getByText("RM 1")).toBeTruthy();
    expect(within(amount).getByText("5")).toBeTruthy();
    expect(within(amount).getByText("2", { includeHiddenElements: true })).toBeTruthy();
    // View info's day rolls its words, never its label.
    expect(screen.getByTestId("preview-Day").props.accessibilityLabel).toBe("Day: Today");
    // The badge that didn't change is plain words; nothing is washed.
    expect(within(screen.getByTestId("preview-badge-Category")).getByText("Food")).toBeTruthy();
    expect(screen.queryByTestId(/^preview-wash/)).toBeNull();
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
        <RowPreview
          model={todo}
          app="To-do"
          templateSlug="todo"
          more
          onMore={() => {}}
          onClose={() => {}}
          expand={{ label: "Open in To-do", onPress: () => {} }}
        />
      </ThemeInkProvider>,
      { wrapper: Wrapper },
    );
    // Expand and Close on the soft grey (board v110 dark: #1f1f22); View info quiet, in ink-3 (round 92).
    expect(screen.getByTestId("row-preview-close")).toHaveStyle({ backgroundColor: t.ink.surface });
    expect(screen.getByTestId("row-preview-expand")).toHaveStyle({ backgroundColor: t.ink.surface });
    expect(screen.getByText("Hide info")).toHaveStyle({ color: t.ink.ink3, fontSize: 13, lineHeight: 18 });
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

describe("the preview's card (board v110, round 81)", () => {
  it("has the app's badge and Close on top, then the values; a row that can't be changed here has no foot", () => {
    render(
      <RowPreview
        model={{ ...model, more: [] }}
        app="Expenses"
        templateSlug="expenses"
        more={false}
        onMore={() => {}}
        onClose={() => {}}
      />,
      { wrapper: Wrapper },
    );
    expect(screen.getByTestId("row-preview-app")).toHaveTextContent("Expenses");
    // The app's badge is the card's heading, as the band's name was.
    expect(screen.getByRole("header", { name: "Expenses" })).toBeOnTheScreen();
    // Close: an xmark on a 32 pt soft grey square with 10 corners.
    expect(screen.getByTestId("row-preview-close")).toHaveStyle({
      width: 32,
      height: 32,
      borderRadius: 10,
      backgroundColor: THEME.light.ink.surface,
    });
    expect(screen.getByRole("button", { name: "Close" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit by voice" })).toBeNull();
    expect(screen.queryByTestId("row-preview-foot")).toBeNull();
  });
});

// The preview as RowDrawer opens it: a card in DrawerShell's Modal, the change layer screen-wide over it (`over`), the
// dim giving way to the veil while its change records; and the dock under it, as the tab layout mounts it.
describe("one owner of the voice at a time, over the preview's Modal", () => {
  const onClose = jest.fn();
  function Sheet() {
    const changing = useRecordingChange("rec-1");
    return (
      <DrawerShell
        onClose={onClose}
        card
        veiled={changing}
        over={<ChangeByVoiceLayer recordId="rec-1" />}
        testID="row-sheet"
      >
        <RowPreview
          model={model}
          app="To-do"
          templateSlug="todo"
          more={false}
          onMore={() => {}}
          onClose={onClose}
          voice="rec-1"
        />
      </DrawerShell>
    );
  }
  const renderSheet = (rec: DockRecorder, { orb = true } = {}) =>
    render(
      <DockProvider recorder={rec}>
        <DockVeil />
        {orb ? <DockOrb /> : null}
        <DockOverlay />
        <Sheet />
      </DockProvider>,
      { wrapper: Wrapper },
    );
  const hidden = { includeHiddenElements: true } as const;
  const layer = () => screen.getByTestId("row-preview-voice-layer");
  const record = () => fireEvent.press(screen.getByRole("button", { name: "Edit by voice" }));
  beforeEach(() => onClose.mockClear());

  it("idle: the preview alone, under its dim, with no voice and no card", () => {
    renderSheet(recorder());
    expect(screen.queryByTestId("row-preview-voice-layer")).toBeNull();
    expect(screen.queryByTestId("dock-listening", hidden)).toBeNull();
    expect(screen.queryByTestId("dock-veil", hidden)).toBeNull();
    fireEvent.press(screen.getByTestId("row-sheet-scrim"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("recording: the voice once, screen-wide above the dock, never in the card, nor under the Modal", () => {
    jest.useFakeTimers({ now: 10_000 });
    renderSheet(recorder());
    record();
    // One float: the words, the waveform and "Tap to send", drawn by the preview's layer.
    expect(screen.getAllByTestId("dock-listening", hidden)).toHaveLength(1);
    expect(screen.getAllByText("Tap to send", hidden)).toHaveLength(1);
    expect(within(layer()).getByTestId("dock-listening", hidden)).toBeOnTheScreen();
    expect(within(screen.getByTestId("dock-overlay")).queryByTestId("dock-listening", hidden)).toBeNull();
    // Nothing of it in the card (its top row, title and foot).
    const card = screen.getByTestId("row-sheet");
    expect(within(card).queryByTestId("row-preview-voice-layer", hidden)).toBeNull();
    expect(within(card).queryByText("Tap to send", hidden)).toBeNull();
    expect(within(card).queryByTestId("dock-waveform", hidden)).toBeNull();
    // Where the dock draws it: 12 in from the sides, SPACE.md above the dock, over the whole screen.
    expect(layer()).toHaveStyle({ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 });
    expect(screen.getByTestId("row-preview-voice-above")).toHaveStyle({
      position: "absolute",
      left: 12,
      right: 12,
      bottom: DOCK_HEIGHT + dockBottom(34) + SPACE.md,
    });
    // The veil stands in for the dim, and a tap beside the card ends nothing.
    expect(screen.getByTestId("dock-veil", hidden)).toBeOnTheScreen();
    fireEvent.press(screen.getByTestId("row-sheet-scrim"));
    expect(onClose).not.toHaveBeenCalled();
    expect(useDockStore.getState().phase).toBe("recording");
    // The preview's mic and the dock's both in their recording look.
    expect(screen.getByTestId("row-preview-voice-stop")).toBeOnTheScreen();
    expect(screen.getByTestId("tab-orb")).toHaveProp("accessibilityLabel", "Stop and send");
  });

  it("the dock's mic sends it as the preview's stop does; with no mic on the screen there is no spot to tap", () => {
    jest.useFakeTimers({ now: 10_000 });
    const rec = recorder();
    const { unmount } = renderSheet(rec);
    record();
    const spot = screen.getByTestId("row-preview-voice-orb");
    expect(spot).toHaveAccessibleName("Stop and send");
    expect(spot).toHaveStyle({
      position: "absolute",
      width: ORB_SIZE,
      height: ORB_SIZE,
      bottom: dockBottom(34),
      left: Dimensions.get("window").width / 2 + MIC_OFFSET - ORB_SIZE / 2,
    });
    act(() => jest.advanceTimersByTime(DOUBLE_TAP_MS + 10));
    fireEvent.press(spot);
    expect(rec.finish).toHaveBeenCalledWith(true, null, "rec-1");
    expect(useDockStore.getState().phase).toBe("idle");
    expect(screen.queryByTestId("dock-listening", hidden)).toBeNull();
    unmount();

    useDockStore.getState().reset();
    renderSheet(recorder(), { orb: false });
    record();
    expect(screen.getByTestId("dock-listening", hidden)).toBeOnTheScreen();
    expect(screen.queryByTestId("row-preview-voice-orb")).toBeNull();
  });

  it("sent: the change's card runs its stages over the preview, once, with no voice and the dim back", () => {
    mockCards = [
      { key: "c1", kind: "voice", heard: "", state: "sending", createdAt: 0, recordId: "rec-1" } as CaptureCard,
    ];
    renderSheet(recorder());
    expect(within(layer()).getByTestId("job-card-c1")).toBeOnTheScreen();
    expect(screen.getAllByTestId("job-card-c1")).toHaveLength(1);
    expect(within(screen.getByTestId("dock-overlay")).queryByTestId("job-card-c1")).toBeNull();
    expect(screen.queryByTestId("dock-listening", hidden)).toBeNull();
    expect(screen.queryByTestId("row-preview-voice-orb")).toBeNull();
    fireEvent.press(screen.getByTestId("row-sheet-scrim"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("refused: its card says why, over the preview", () => {
    const capture = {
      id: "cap-1",
      status: "failed",
      decision: { changeRefused: { reason: "notFound" } },
      entries: [],
      collectionId: null,
      error: CHANGE_REFUSED.notFound,
    };
    mockCards = [
      {
        key: "r1",
        kind: "voice",
        heard: "make it Friday",
        state: "failed",
        createdAt: 0,
        recordId: "rec-1",
        error: CHANGE_REFUSED.notFound,
        result: { capture, outcome: "change_refused" },
      } as unknown as CaptureCard,
    ];
    renderSheet(recorder());
    expect(within(layer()).getAllByText(CHANGE_REFUSED.notFound)).toHaveLength(1);
    expect(screen.queryByText(/Couldn't save/)).toBeNull();
  });

  it("on Home's app page the veil still stands in, and the voice is the preview's alone", () => {
    jest.useFakeTimers({ now: 10_000 });
    useHomeStore.setState({ focused: true, shown: "todo" });
    renderSheet(recorder());
    record();
    expect(screen.getByTestId("dock-veil", hidden)).toBeOnTheScreen();
    expect(screen.getAllByTestId("dock-listening", hidden)).toHaveLength(1);
    expect(within(layer()).getByTestId("dock-listening", hidden)).toBeOnTheScreen();
  });

  it("cancelled with its ✕: the preview closes and the recording is thrown away, nothing sent", () => {
    jest.useFakeTimers({ now: 10_000 });
    const rec = recorder();
    function Closing() {
      const [open, setOpen] = useState(true);
      onClose.mockImplementation(() => setOpen(false));
      return open ? <Sheet /> : null;
    }
    render(
      <DockProvider recorder={rec}>
        <DockVeil />
        <DockOrb />
        <DockOverlay />
        <Closing />
      </DockProvider>,
      { wrapper: Wrapper },
    );
    record();
    act(() => jest.advanceTimersByTime(DOUBLE_TAP_MS + 10));
    fireEvent.press(screen.getByTestId("row-preview-close"));
    expect(rec.finish).toHaveBeenCalledWith(false, null, "rec-1");
    expect(useDockStore.getState().phase).toBe("idle");
    expect(screen.queryByTestId("dock-listening", hidden)).toBeNull();
  });
});
