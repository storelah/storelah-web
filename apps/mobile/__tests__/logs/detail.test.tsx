// The capture detail sheet (T41b): it opens on the row's cached copy and reads the capture fresh, shows a saved entry's
// stored rows at once (no toggle), a held entry's picker (not for a read-only account; settled there, its dock card is read again),
// and the recording as a pill whose player is handed the session Cookie header, since the native player fetches
// GET /api/captures/:id/audio itself. Its header names the app and status as the entry's row does.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import * as Audio from "expo-audio";
import type { ReactElement } from "react";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { CaptureCard } from "@storelah/shared/capture/queue-core";
import type { CaptureResponse, FieldDTO } from "@storelah/shared/domain/dto";

import { CaptureDetail } from "@/features/logs/Detail";
import { clock, MiniPlayer } from "@/features/logs/MiniPlayer";
import { qk } from "@/lib/api/queries/keys";
import type { SessionState } from "@/lib/auth/session";
import { useDockStore } from "@/store/dock";
import { setAppearance } from "@/ui/appearance";
import { DARK_INK, DARK_SHEET, HOME, PAGE_DARK_INK } from "@/ui/tokens";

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

  it("opens on the cached row, then shows the saved rows at once and the player", async () => {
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
    // Filed: the app's name, and no status beside it.
    expect(screen.getByTestId("capture-detail-app")).toHaveProp("accessibilityLabel", "Money");
    expect(screen.getByTestId("mini-player")).toBeOnTheScreen();
    await waitFor(() => expect(path(0)).toBe("/api/captures/cap-1"));

    // Until the fresh copy arrives, the table's place is held.
    expect(screen.getByTestId("capture-detail-stored-loading")).toBeOnTheScreen();
    await act(async () => release());
    // Shown at once, with no toggle and no "app › table" line: the app's name is the header's.
    const stored = await screen.findByTestId("capture-detail-stored");
    expect(screen.queryByTestId("capture-detail-stored-toggle")).toBeNull();
    expect(screen.queryByText("View saved data")).toBeNull();
    expect(within(stored).queryByText("Money › Expenses")).toBeNull();
    expect(screen.queryAllByTestId(/^app-icon-/, { includeHiddenElements: true })).toHaveLength(0);
    expect(within(stored).getByText("nasi lemak")).toBeOnTheScreen();
  });

  /** A dock card the capture came back held on: it tells the person it waits in Notifications, so in this sheet. */
  const heldCard = (key: string, captureId: string): CaptureCard => ({
    key,
    kind: "voice",
    heard: "nasi lemak twelve",
    state: "failed",
    held: true,
    needs: "choose",
    error: "It's waiting for you in Notifications.",
    captureId,
    createdAt: 1,
  });

  it("shows a held entry's picker: which app, and nothing else", async () => {
    mockCards = [heldCard("k1", "cap-1")];
    respond(200, HELD);
    show(<CaptureDetail captureId="cap-1" onClose={jest.fn()} />);
    expect(await screen.findByTestId("held-question")).toHaveTextContent("Which app?");
    // Not sure where it goes: it is not filed under the app it leans to, and asks for a choice.
    expect(screen.getByTestId("capture-detail-app")).toHaveProp("accessibilityLabel", "Unsaved, Choose where to save");
    expect(screen.getByTestId("capture-detail-status-needs", { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByTestId("held-discard")).toBeNull();
  });

  it("a choice closes the sheet and saves in the background, reading that entry's dock card again", async () => {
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
    const invalidate = jest.spyOn(client, "invalidateQueries");
    activate(await screen.findByTestId("held-app-Money"));
    expect(onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(mockRecheck).toHaveBeenCalledWith("k1"));
    // Only the card on this capture: another entry's card is left as it is.
    expect(mockRecheck).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toMatch(/\/api\/captures\/cap-1$/);
    expect(JSON.parse(String(init.body))).toMatchObject({ action: "confirm", collectionId: "col-1" });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: qk.captureLogs });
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

describe("CaptureDetail's ground", () => {
  afterEach(() => act(() => setAppearance("system")));

  it.each(["light", "dark"] as const)("is a dark sheet in %s mode, from that scheme's palette", async (scheme) => {
    act(() => setAppearance(scheme));
    respond(200, SAVED);
    show(<CaptureDetail captureId="cap-1" onClose={jest.fn()} />);
    const sheet = screen.getByTestId("capture-detail");
    expect(StyleSheet.flatten(sheet.props.style).backgroundColor).toBe(DARK_SHEET[scheme].ground);
    // Light keeps the band's raised grey and inks; dark is the board's dark page, never the old band black.
    expect(DARK_SHEET[scheme]).toEqual(
      scheme === "dark" ? { ground: "#121214", ink: PAGE_DARK_INK } : { ground: HOME.card, ink: DARK_INK },
    );
    const title = await screen.findByTestId("capture-detail-title");
    expect(StyleSheet.flatten(title.props.style).color).toBe(DARK_SHEET[scheme].ink.ink);
    await waitFor(() => expect(client.getQueryState(qk.capture("cap-1"))?.status).toBe("success"));
  });
});

describe("a spoken change in its Notifications sheet", () => {
  const change = {
    recordId: "rec-1",
    name: "Chicken rice",
    collectionId: "col-1",
    table: "Expenses",
    app: "Money",
    appSlug: "money",
    before: { amount: 12 },
    after: { amount: 15 },
    applied: true,
  };
  // A change reported late (or while offline): its card never offered Undo, so this sheet does.
  const CHANGED: CaptureResponse = {
    capture: captureOf({
      transcript: "change the chicken rice to 15",
      collectionId: null,
      recordIds: [],
      entries: [],
      decision: { changed: change },
    }),
    outcome: "changed",
    changed: change,
  };

  it("says what it changed, and Undo sends the values from before back", async () => {
    respond(200, CHANGED);
    show(<CaptureDetail captureId="cap-1" onClose={jest.fn()} />);
    expect(await screen.findByText("Changed Chicken rice in Expenses.")).toBeOnTheScreen();
    // Not the saved rows' "Its table no longer exists": a change keeps no table of its own.
    expect(screen.queryByText("Its table no longer exists.")).toBeNull();
    respond(200, { ok: true, id: "rec-1" });
    await act(async () => activate(screen.getByTestId("capture-detail-undo")));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(path(1)).toBe("/api/records/rec-1");
    const init = fetchMock.mock.calls[1][1] as RequestInit;
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toMatchObject({ data: { amount: 12 } });
    expect(await screen.findByText("Chicken rice is back as it was.")).toBeOnTheScreen();
    expect(screen.queryByTestId("capture-detail-undo")).toBeNull();
  });

  it("says why an Undo was refused, and offers it again", async () => {
    respond(200, CHANGED);
    show(<CaptureDetail captureId="cap-1" onClose={jest.fn()} />);
    await screen.findByTestId("capture-detail-undo");
    respond(404, { error: "Not found" });
    await act(async () => activate(screen.getByTestId("capture-detail-undo")));
    expect(await screen.findByTestId("capture-detail-undo-failed")).toHaveTextContent("Not found");
    expect(screen.getByTestId("capture-detail-undo")).toBeOnTheScreen();
  });

  it("offers no Undo to an account whose changes are off", async () => {
    mockSessionState = "readOnly";
    respond(200, CHANGED);
    show(<CaptureDetail captureId="cap-1" onClose={jest.fn()} />);
    expect(await screen.findByText("Changed Chicken rice in Expenses.")).toBeOnTheScreen();
    expect(screen.queryByTestId("capture-detail-undo")).toBeNull();
  });
});
