import * as Location from "expo-location";

import type { CaptureResponse } from "@storelah/shared/domain/dto";

import { __resetLocated, locateCapture, phonePosition, reversePlace } from "@/features/capture/location";

const loc = Location as unknown as typeof Location & {
  __set: (s: Record<string, unknown>) => void;
  __reset: () => void;
};

jest.mock("@/lib/api/client", () => ({ apiPost: jest.fn() }));

const RUNS = [
  { key: "date", label: "Date", type: "date", options: {} },
  { key: "where", label: "Where", type: "location", options: {} },
];

function view(fields: { key: string; type: string }[], entries: Record<string, unknown>[]): CaptureResponse {
  return {
    capture: { id: "c1", status: "saved", entries },
    collection: { id: "t1", key: "runs", label: "Runs", appSlug: "gym", appName: "Gym", fields },
  } as unknown as CaptureResponse;
}

beforeEach(() => {
  loc.__reset();
  __resetLocated();
});

describe("phonePosition", () => {
  it("asks for 'when in use' permission the first time, then reverse geocodes on the phone", async () => {
    const pos = await phonePosition();
    expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(pos).toEqual({ lat: 3.1789, lng: 101.7036, accuracy: 12, label: "Taman Tasik Titiwangsa, Kuala Lumpur" });
  });

  it("refused: no position, and it is not asked again", async () => {
    loc.__set({ answer: "denied" });
    expect(await phonePosition()).toBeNull();
    expect(await phonePosition()).toBeNull();
    expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it("no fix (location off): null, never a throw", async () => {
    loc.__set({ status: "granted", coords: null });
    expect(await phonePosition()).toBeNull();
  });

  it("the reverse geocoder failing or knowing nothing leaves the place without words (the coordinates show)", async () => {
    loc.__set({ status: "granted", addresses: new Error("geocoder down") });
    expect(await reversePlace(3.1789, 101.7036)).toBeNull();
    expect((await phonePosition())?.label).toBeNull();
    loc.__set({ addresses: [] });
    expect(await reversePlace(3.1789, 101.7036)).toBeNull();
  });
});

describe("locateCapture", () => {
  const now = Date.now();

  it("sends the phone's position for an entry saved into a table with a place", async () => {
    const post = jest.fn(async () => ({ located: 1 }));
    expect(await locateCapture("c1", view(RUNS, [{ date: "2026-10-19", where: null }]), now, post)).toBe(true);
    expect(post).toHaveBeenCalledWith("/api/captures/c1", {
      action: "locate",
      location: { lat: 3.1789, lng: 101.7036, accuracy: 12, label: "Taman Tasik Titiwangsa, Kuala Lumpur" },
    });
    // Once per capture.
    expect(await locateCapture("c1", view(RUNS, [{ where: null }]), now, post)).toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("never asks for or sends the position for a table without a place", async () => {
    const post = jest.fn(async () => ({ located: 1 }));
    const fields = [{ key: "item", label: "Item", type: "text", options: {} }];
    expect(await locateCapture("c2", view(fields, [{ item: "x" }]), now, post)).toBe(false);
    expect(Location.getForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it("permission refused: the entry stays saved without a place", async () => {
    loc.__set({ answer: "denied" });
    const post = jest.fn(async () => ({ located: 1 }));
    expect(await locateCapture("c3", view(RUNS, [{ where: null }]), now, post)).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });

  it("a held capture is not located until it is saved", async () => {
    const post = jest.fn(async () => ({ located: 1 }));
    const held = view(RUNS, [{ where: null }]);
    (held.capture as { status: string }).status = "needs_confirmation";
    expect(await locateCapture("c5", held, now, post)).toBe(false);
    expect(Location.getForegroundPermissionsAsync).not.toHaveBeenCalled();
    // Saved later: it settles again and is located then.
    expect(await locateCapture("c5", view(RUNS, [{ where: null }]), now, post)).toBe(true);
  });

  it("an entry sent long after it was made is left without a place", async () => {
    const post = jest.fn(async () => ({ located: 1 }));
    expect(await locateCapture("c4", view(RUNS, [{ where: null }]), now - 60 * 60_000, post)).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });
});

describe("settleCapture locates a held capture saved from any surface", () => {
  // Required after the mocks above: settle.ts pulls the API client in.
  const { settleCapture, deps } =
    require("@/features/capture/held/settle") as typeof import("@/features/capture/held/settle");
  const client = () => ({ setQueryData: jest.fn(), invalidateQueries: jest.fn(async () => {}) }) as never;

  afterEach(() => {
    deps.locate = undefined;
  });

  it("asks for the place once saved, even with no dock card for it (Notifications, after a restart)", async () => {
    const locate = jest.fn(async () => true);
    deps.locate = locate;
    const saved = view(RUNS, [{ where: null }]);
    (saved.capture as { status: string; createdAt: string }).status = "confirmed";
    (saved.capture as { createdAt: string }).createdAt = "2026-10-19T08:00:00.000Z";
    const queue = { snapshot: () => [], recheck: jest.fn() } as never;
    settleCapture(client(), "c9", saved, { queue });
    expect(locate).toHaveBeenCalledWith("c9", saved, Date.parse("2026-10-19T08:00:00.000Z"));
  });

  it("an entry recorded long ago and uploaded late from the outbox is never located, even saved just now", async () => {
    const { apiPost } = jest.requireMock("@/lib/api/client") as { apiPost: jest.Mock };
    apiPost.mockClear();
    const saved = view(RUNS, [{ where: null }]);
    Object.assign(saved.capture, {
      status: "confirmed",
      createdAt: new Date().toISOString(),
      recordedAt: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
    });
    settleCapture(client(), "c11", saved, { queue: null });
    await new Promise((r) => setTimeout(r, 0));
    expect(Location.getForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("after the person cleared or set the place (skipLocate), a save never asks for or sends the position", async () => {
    const { apiPost } = jest.requireMock("@/lib/api/client") as { apiPost: jest.Mock };
    apiPost.mockClear();
    const { skipLocate } = require("@/features/capture/location") as typeof import("@/features/capture/location");
    skipLocate("c12");
    const saved = view(RUNS, [{ where: null }]);
    Object.assign(saved.capture, { status: "confirmed", createdAt: new Date().toISOString() });
    settleCapture(client(), "c12", saved, { queue: null });
    await new Promise((r) => setTimeout(r, 0));
    expect(Location.getForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("does not ask while it is still held, nor for a discarded one", () => {
    const locate = jest.fn(async () => true);
    deps.locate = locate;
    for (const status of ["needs_confirmation", "discarded"]) {
      const v = view(RUNS, [{ where: null }]);
      (v.capture as { status: string }).status = status;
      settleCapture(client(), "c10", v, { queue: null });
    }
    expect(locate).not.toHaveBeenCalled();
  });
});
