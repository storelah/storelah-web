// The capture detail sheet (T41b): it opens on the row's cached copy and reads the capture fresh, shows a saved entry's
// stored rows folded, a held entry's picker (not for a read-only account; settled there, its dock card is read again),
// and the recording as a pill whose player is handed the session Cookie header, since the native player fetches
// GET /api/captures/:id/audio itself. The icon legend explains every mark the rows draw.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import * as Audio from "expo-audio";
import type { ReactElement } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { CaptureCard } from "@storelah/shared/capture/queue-core";
import type { CaptureResponse, FieldDTO } from "@storelah/shared/domain/dto";

import { CaptureDetail } from "@/features/logs/Detail";
import { LegendButton, LogsLegend } from "@/features/logs/Legend";
import { clock, MiniPlayer } from "@/features/logs/MiniPlayer";
import { qk } from "@/lib/api/queries/keys";
import type { SessionState } from "@/lib/auth/session";
import { useDockStore } from "@/store/dock";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
let mockSessionState: SessionState = "ready";
jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: mockSessionState, me: { user: { id: "user-a" } } }),
}));
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
// The dock's queue: which user the sheet asks for it with (none when the dock leaves it off), and its cards.
const mockQueueFor = jest.fn();
const mockRecheck = jest.fn(async () => {});
let mockCards: CaptureCard[] = [];
const mockQueue = { recheck: mockRecheck, snapshot: () => mockCards };
jest.mock("@/features/capture/queue", () => ({
  useCaptureQueue: (userId: string | undefined) => {
    mockQueueFor(userId);
    return userId ? mockQueue : null;
  },
}));

type PlayerMock = {
  __player: { replace: jest.Mock; play: jest.Mock; pause: jest.Mock; seekTo: jest.Mock };
  __setPlayerStatus: (s: Record<string, unknown>) => void;
  __reset: () => void;
};
const audio = Audio as unknown as PlayerMock & typeof Audio;

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
function respond(status: number, body: unknown) {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
}
const path = (i: number) => (fetchMock.mock.calls[i][0] as string).replace(/^https?:\/\/[^/]+/, "");

const activate = (el: Parameters<typeof fireEvent>[0]) =>
  fireEvent(el, "accessibilityAction", { nativeEvent: { actionName: "activate" } });

const field = (key: string, type: FieldDTO["type"], label: string): FieldDTO => ({
  id: key,
  tenantId: "t",
  collectionId: "col-1",
  key,
  label,
  type,
  required: false,
  options: {},
  description: "",
  position: 0,
});

function captureOf(over: Partial<CaptureResponse["capture"]> = {}): CaptureResponse["capture"] {
  return {
    id: "cap-1",
    tenantId: "t",
    kind: "voice",
    mediaKey: "audio/cap-1.wav",
    transcript: "nasi lemak twelve",
    decision: {},
    extraction: {},
    entries: [{ item: "nasi lemak", amount: 12 }],
    confidence: 0.9,
    status: "saved",
    stage: null,
    stageDetail: null,
    collectionId: "col-1",
    recordIds: ["r1"],
    error: null,
    timings: {},
    clientKey: null,
    appId: "app-1",
    userId: "user-a",
    attempts: 1,
    updatedAt: "2026-10-15T05:00:00Z",
    createdAt: "2026-10-15T05:00:00Z",
    ...over,
  };
}

const SAVED: CaptureResponse = {
  capture: captureOf(),
  collection: {
    id: "col-1",
    key: "expenses",
    label: "Expenses",
    appSlug: "money",
    appName: "Money",
    appIcon: null,
    appIconColor: null,
    fields: [field("item", "text", "Item"), field("amount", "currency", "Amount")],
  },
};

const HELD: CaptureResponse = {
  capture: captureOf({
    status: "needs_confirmation",
    collectionId: null,
    recordIds: [],
    entries: [],
    decision: { suggestions: [{ collectionId: "col-1", appName: "Money", label: "Expenses", probability: 0.6 }] },
  }),
  suggestionFields: { "col-1": [field("item", "text", "Item")] },
};

let client: QueryClient;
function show(ui: ReactElement, seed?: (c: QueryClient) => void) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  seed?.(client);
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </SafeAreaProvider>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  mockPush.mockReset();
  mockQueueFor.mockClear();
  mockRecheck.mockClear();
  mockCards = [];
  mockSessionState = "ready";
  audio.__reset();
  useDockStore.getState().reset();
});

afterEach(() => client?.clear());

describe("MiniPlayer", () => {
  it("fetches nothing until pressed, then hands the player the audio URL with the session Cookie header", async () => {
    show(<MiniPlayer captureId="cap 1" />);
    expect(audio.__player.replace).not.toHaveBeenCalled();
    expect(screen.getByText("Play audio")).toBeOnTheScreen();

    await act(async () => activate(screen.getByTestId("mini-player")));
    await waitFor(() => expect(audio.__player.play).toHaveBeenCalledTimes(1));
    const source = audio.__player.replace.mock.calls[0][0] as { uri: string; headers: Record<string, string> };
    expect(source.uri).toMatch(/\/api\/captures\/cap%201\/audio$/);
    expect(source.headers.cookie).toBe("storelah.session=abc");
    expect(source.headers["x-client"]).toBe("ios");
    // Plays through the silent switch, mixing with other apps (the recorder's idle mode).
    expect(Audio.setAudioModeAsync).toHaveBeenCalledWith(expect.objectContaining({ playsInSilentMode: true }));

    act(() => audio.__setPlayerStatus({ currentTime: 1.2, duration: 4.4 }));
    expect(screen.getByTestId("mini-player-time")).toHaveTextContent("0:01 / 0:04");
    expect(screen.getByRole("button", { name: "Pause recording" })).toBeOnTheScreen();

    await act(async () => activate(screen.getByTestId("mini-player")));
    expect(audio.__player.pause).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Play audio")).toBeOnTheScreen();
  });

  it("starts again from the top after the end, without asking for the file again", async () => {
    show(<MiniPlayer captureId="cap-1" />);
    await act(async () => activate(screen.getByTestId("mini-player")));
    act(() => audio.__setPlayerStatus({ playing: false, didJustFinish: true, currentTime: 4.4, duration: 4.4 }));
    await act(async () => activate(screen.getByTestId("mini-player")));
    expect(audio.__player.seekTo).toHaveBeenCalledWith(0);
    expect(audio.__player.replace).toHaveBeenCalledTimes(1);
    expect(audio.__player.play).toHaveBeenCalledTimes(2);
  });

  it("says so when the recording cannot be played", async () => {
    show(<MiniPlayer captureId="cap-1" />);
    await act(async () => activate(screen.getByTestId("mini-player")));
    act(() => audio.__setPlayerStatus({ playing: false, error: "404" }));
    expect(screen.getByTestId("mini-player-failed")).toHaveTextContent("The recording could not be played.");
  });

  it("pauses when the dock starts recording, and stays off (no play, no audio mode switch) until it ends", async () => {
    show(<MiniPlayer captureId="cap-1" />);
    await act(async () => activate(screen.getByTestId("mini-player")));
    expect(audio.__player.play).toHaveBeenCalledTimes(1);
    act(() => {
      useDockStore.getState().dispatch({ type: "tap", voice: true, now: 10_000 });
    });
    expect(useDockStore.getState().phase).toBe("recording");
    expect(audio.__player.pause).toHaveBeenCalled();
    expect(screen.getByTestId("mini-player")).toBeDisabled();
    (Audio.setAudioModeAsync as jest.Mock).mockClear();
    await act(async () => activate(screen.getByTestId("mini-player")));
    // Played now, it would go out of the speaker into the new recording.
    expect(audio.__player.play).toHaveBeenCalledTimes(1);
    expect(Audio.setAudioModeAsync).not.toHaveBeenCalled();

    act(() => useDockStore.getState().reset());
    expect(screen.getByTestId("mini-player")).not.toBeDisabled();
    await act(async () => activate(screen.getByTestId("mini-player")));
    expect(audio.__player.play).toHaveBeenCalledTimes(2);
  });

  it("never plays a start that a recording overtook", async () => {
    let release!: () => void;
    (Audio.setAudioModeAsync as jest.Mock).mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    show(<MiniPlayer captureId="cap-1" />);
    await act(async () => activate(screen.getByTestId("mini-player")));
    act(() => {
      useDockStore.getState().dispatch({ type: "tap", voice: true, now: 10_000 });
    });
    await act(async () => release());
    expect(audio.__player.play).not.toHaveBeenCalled();
  });

  it("lets a press give up a start that stalls, so the pill answers again", async () => {
    // The stream never reports playing nor an error (stuck buffering).
    audio.__player.play.mockImplementationOnce(() => {});
    show(<MiniPlayer captureId="cap-1" />);
    await act(async () => activate(screen.getByTestId("mini-player")));
    expect(screen.getByTestId("mini-player")).toBeBusy();
    await act(async () => activate(screen.getByTestId("mini-player")));
    expect(audio.__player.pause).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("mini-player")).not.toBeBusy();
    await act(async () => activate(screen.getByTestId("mini-player")));
    expect(audio.__player.play).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "Pause recording" })).toBeOnTheScreen();
  });

  it("writes times as m:ss", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(Number.NaN)).toBe("0:00");
    expect(clock(65.9)).toBe("1:05");
  });
});

describe("capture detail sheet", () => {
  const cachedRow = {
    ...captureOf(),
    appName: "Money",
    appSlug: "money",
    appIcon: null,
    appIconColor: null,
    collectionLabel: "Expenses",
  };
  const seedLogs = (c: QueryClient) =>
    c.setQueryData(qk.captures({ app: null }), {
      pages: [{ rows: [cachedRow], nextCursor: null, now: "2026-10-15T06:00:00Z" }],
      pageParams: [null],
    });

  it("opens on the cached row, then shows the saved rows folded under View stored data and the player", async () => {
    let release!: () => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve(
              new Response(JSON.stringify(SAVED), { status: 200, headers: { "content-type": "application/json" } }),
            );
        }),
    );
    show(<CaptureDetail captureId="cap-1" onClose={jest.fn()} />, seedLogs);
    // The header is there before the fresh copy arrives: no spinner first.
    expect(screen.getByTestId("capture-detail-title")).toHaveTextContent("“nasi lemak twelve”");
    expect(screen.getByTestId("mini-player")).toBeOnTheScreen();
    await waitFor(() => expect(path(0)).toBe("/api/captures/cap-1"));

    await act(async () => release());
    expect(screen.queryByTestId("capture-detail-stored")).toBeNull();
    activate(screen.getByTestId("capture-detail-stored-toggle"));
    const stored = await screen.findByTestId("capture-detail-stored");
    expect(within(stored).getByText("Money › Expenses")).toBeOnTheScreen();
    expect(within(stored).getByText("nasi lemak")).toBeOnTheScreen();
  });

  /** A dock card the capture came back held on: it tells the person to confirm it in Logs, so in this sheet. */
  const heldCard = (key: string, captureId: string): CaptureCard => ({
    key,
    kind: "voice",
    heard: "nasi lemak twelve",
    state: "failed",
    held: true,
    error: "Not sure where this goes: confirm it in Logs.",
    captureId,
    createdAt: 1,
  });

  it("shows a held entry's picker, and closes once it is discarded there", async () => {
    mockCards = [heldCard("k1", "cap-1")];
    const onClose = jest.fn();
    respond(200, HELD);
    show(<CaptureDetail captureId="cap-1" onClose={onClose} />);
    expect(await screen.findByTestId("held-question")).toBeOnTheScreen();
    expect(screen.getByTestId("capture-detail-meta")).toHaveTextContent(/· Needs confirming$/);
    const invalidate = jest.spyOn(client, "invalidateQueries");
    respond(200, { ok: true });
    activate(screen.getByTestId("held-discard"));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toMatch(/\/api\/captures\/cap-1$/);
    expect(JSON.parse(String(init.body))).toEqual({ action: "discard" });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: qk.captureLogs });
    // Its dock card stops asking for it: read again, it says how it ended.
    expect(mockRecheck).toHaveBeenCalledWith("k1");
  });

  it("files a held entry in one tap, stays open on it saved, and reads that entry's dock card again", async () => {
    const sending: CaptureCard = { key: "k3", kind: "text", heard: "kopi two", state: "sending", createdAt: 2 };
    mockCards = [heldCard("k1", "cap-1"), heldCard("k2", "cap-2"), sending];
    const onClose = jest.fn();
    respond(200, HELD);
    show(<CaptureDetail captureId="cap-1" onClose={onClose} />);
    expect(mockQueueFor).toHaveBeenCalledWith("user-a");
    respond(200, {
      ok: true,
      recordIds: ["r1"],
      collectionId: "col-1",
      entries: [{ item: "nasi lemak" }],
      fields: [field("item", "text", "Item")],
    });
    activate(await screen.findByTestId("held-place-col-1"));
    await waitFor(() => expect(mockRecheck).toHaveBeenCalledWith("k1"));
    // Only the card on this capture: another entry's card is left as it is.
    expect(mockRecheck).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toMatch(/\/api\/captures\/cap-1$/);
    expect(JSON.parse(String(init.body))).toMatchObject({ action: "confirm", collectionId: "col-1" });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByTestId("held-question")).toBeNull();
    activate(screen.getByTestId("capture-detail-stored-toggle"));
    const stored = await screen.findByTestId("capture-detail-stored");
    expect(within(stored).getByText("Money › Expenses")).toBeOnTheScreen();
  });

  it("keeps a read-only account from filing a held entry, and never binds the queue the dock leaves off", async () => {
    mockSessionState = "readOnly";
    respond(200, HELD);
    show(<CaptureDetail captureId="cap-1" onClose={jest.fn()} />);
    expect(await screen.findByTestId("capture-detail-read-only")).toBeOnTheScreen();
    expect(screen.queryByTestId("held-question")).toBeNull();
    expect(mockQueueFor).toHaveBeenCalled();
    expect(mockQueueFor).not.toHaveBeenCalledWith("user-a");
  });

  it("offers Try Again when the entry does not load, and has no player for a typed entry", async () => {
    respond(500, { error: "boom" });
    show(<CaptureDetail captureId="cap-1" onClose={jest.fn()} />);
    expect(await screen.findByTestId("capture-detail-error")).toBeOnTheScreen();
    respond(200, { ...SAVED, capture: captureOf({ kind: "text", mediaKey: null }) });
    fireEvent.press(screen.getByRole("button", { name: /Try Again/ }));
    expect(await screen.findByTestId("capture-detail-title")).toHaveTextContent("“nasi lemak twelve”");
    expect(screen.queryByTestId("mini-player")).toBeNull();
  });

  it("closes from its close button", async () => {
    const onClose = jest.fn();
    respond(200, SAVED);
    show(<CaptureDetail captureId="cap-1" onClose={onClose} />, seedLogs);
    activate(screen.getByTestId("capture-detail-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
    // Let the fresh read land inside the test, not after it.
    await waitFor(() => expect(client.getQueryState(qk.capture("cap-1"))?.status).toBe("success"));
  });
});

describe("icon legend", () => {
  it("explains every mark a row can lead with, and closes", () => {
    const onClose = jest.fn();
    show(<LogsLegend onClose={onClose} />);
    for (const key of ["saved", "needs_confirmation", "failed", "processing", "discarded", "saved-gone", "unread"]) {
      expect(screen.getByTestId(`logs-legend-${key}`)).toBeOnTheScreen();
    }
    expect(screen.getByLabelText(/^Needs you\. /)).toBeOnTheScreen();
    activate(screen.getByTestId("logs-legend-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("opens from the Logs header's i", () => {
    show(<LegendButton />);
    activate(screen.getByRole("button", { name: "What these icons mean" }));
    expect(mockPush).toHaveBeenCalledWith("/capture/legend");
  });
});
