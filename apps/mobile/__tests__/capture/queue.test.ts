import * as FileSystem from "expo-file-system/legacy";
import * as Network from "expo-network";

import { afterUpload, type OutboxItem } from "@storelah/shared/capture/outbox-core";
import type { CaptureQueueDeps, UploadReply } from "@storelah/shared/capture/queue-core";
import type { CaptureResponse } from "@storelah/shared/domain/dto";

import { createOutboxStore, OUTBOX_DB_NAME, outboxDir, resetOutboxDatabase } from "@/features/capture/outbox-store";
import { createMobileQueue, onCaptureChanged } from "@/features/capture/queue";
import { onQuotaAnswer } from "@/features/capture/quota";
import { getCapture, MISSING_RECORDING, uploadCapture } from "@/features/capture/transport";
import { onAuthLost } from "@/lib/api/client";

import * as fsMock from "../../test-utils/file-system";
import * as sqliteMock from "../../test-utils/sqlite-node";

jest.mock("expo-sqlite", () => require("../../test-utils/sqlite-node"));
jest.mock("expo-file-system/legacy", () => require("../../test-utils/file-system"));
jest.mock("expo-network", () => ({
  addNetworkStateListener: jest.fn(() => ({ remove: () => {} })),
  getNetworkStateAsync: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })),
}));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: () => "better-auth.session_token=abc" } }));

afterEach(() => {
  resetOutboxDatabase();
  fsMock.__reset();
});

/** Lets every queued promise chain (the queue, then the store's statements) run to where it waits. */
const flush = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const item = (key: string, over: Partial<OutboxItem> = {}): OutboxItem => ({
  key,
  kind: "text",
  text: "nasi lemak",
  createdAt: 1,
  state: "pending",
  attempts: 0,
  nextAttemptAt: 1,
  leaseUntil: 0,
  ...over,
});

const rawRows = () =>
  sqliteMock.__database(OUTBOX_DB_NAME)?.prepare("SELECT * FROM outbox ORDER BY user_id, key").all() ?? [];

describe("outbox store (sqlite)", () => {
  it("keeps each user's rows apart, updates in place and wipes only that user's", async () => {
    const a = createOutboxStore("user-a");
    const b = createOutboxStore("user-b");
    await a.put(item("k1", { createdAt: 1 }));
    await a.put(item("k2", { createdAt: 2, appId: "app-1" }));
    await b.put(item("k3"));
    expect((await a.all()).map((i) => i.key)).toEqual(["k1", "k2"]);
    expect((await b.all()).map((i) => i.key)).toEqual(["k3"]);
    expect(rawRows().map((r) => [r.user_id, r.key])).toEqual([
      ["user-a", "k1"],
      ["user-a", "k2"],
      ["user-b", "k3"],
    ]);
    expect((await a.all())[1]).toEqual(item("k2", { createdAt: 2, appId: "app-1" }));

    expect(await a.update("k1", (cur) => ({ ...cur, state: "uploaded", captureId: "c1" }))).toMatchObject({
      state: "uploaded",
    });
    // Declined: the item as it was. Missing (or another user's): null.
    expect(await a.update("k2", () => null)).toMatchObject({ key: "k2", state: "pending" });
    expect(await a.update("nope", (cur) => cur)).toBeNull();
    expect(await a.update("k3", (cur) => ({ ...cur, state: "rejected" }))).toBeNull();
    expect(await b.all()).toEqual([item("k3")]);
    expect(await a.pendingCount()).toBe(1);
    expect(await b.pendingCount()).toBe(1);

    await a.delete("k2");
    await a.delete("k3");
    expect((await a.all()).map((i) => i.key)).toEqual(["k1"]);
    expect(await b.all()).toHaveLength(1);
    await a.wipe();
    expect(await a.all()).toEqual([]);
    expect(await b.all()).toHaveLength(1);
  });

  it("keeps every field, the server's Retry-After and the error included", async () => {
    const s = createOutboxStore("user-a");
    const full = item("k1", {
      attempts: 3,
      nextAttemptAt: 50,
      limitedUntil: 90,
      leaseUntil: 7,
      error: "Too many captures.",
    });
    await s.put(full);
    expect(await s.all()).toEqual([full]);
  });

  it("keeps the entry a recording changes, and gives an older install's table that column in place", async () => {
    // An install from before "Change by voice": its table has no record_id, and holds an entry still to send.
    const old = await sqliteMock.openDatabaseAsync(OUTBOX_DB_NAME);
    await old.execAsync(`CREATE TABLE outbox (user_id TEXT NOT NULL, key TEXT NOT NULL, kind TEXT NOT NULL, text TEXT,
      audio_uri TEXT, mime TEXT, app_id TEXT, created_at INTEGER NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL,
      next_attempt_at INTEGER NOT NULL, limited_until INTEGER, lease_until INTEGER NOT NULL, capture_id TEXT, error TEXT,
      PRIMARY KEY (user_id, key))`);
    await old.runAsync(
      "INSERT INTO outbox (user_id, key, kind, text, created_at, state, attempts, next_attempt_at, lease_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      "user-a",
      "k0",
      "text",
      "nasi lemak",
      1,
      "pending",
      0,
      1,
      0,
    );
    const s = createOutboxStore("user-a");
    expect(await s.all()).toEqual([item("k0")]);
    await s.put(
      item("k1", {
        kind: "voice",
        text: undefined,
        audioUri: "file:///docs/change.wav",
        mime: "audio/wav",
        recordId: "rec-1",
      }),
    );
    expect((await s.all())[1].recordId).toBe("rec-1");
    expect(rawRows().map((r) => r.record_id)).toEqual([null, "rec-1"]);
  });

  it("never writes audio bytes", async () => {
    const s = createOutboxStore("user-a");
    await s.put(item("k1", { kind: "voice", text: undefined, audio: new ArrayBuffer(8), mime: "audio/wav" }));
    expect((await s.all())[0].audio).toBeUndefined();
    expect(Object.keys(rawRows()[0])).not.toContain("audio");
  });

  it("moves a recording into the user's folder and deletes it once its row no longer needs it", async () => {
    const s = createOutboxStore("user-a");
    fsMock.__addFile("file:///docs/recording-1.wav");
    fsMock.__addFile("file:///docs/recording-2.wav");
    const dir = outboxDir("user-a");
    await s.put(item("k1", { kind: "voice", audioUri: "file:///docs/recording-1.wav", mime: "audio/wav" }));
    await s.put(item("k2", { kind: "voice", audioUri: "file:///docs/recording-2.wav", mime: "audio/wav" }));
    expect((await s.all()).map((i) => i.audioUri)).toEqual([`${dir}k1.wav`, `${dir}k2.wav`]);
    expect(fsMock.__files()).toEqual([`${dir}k1.wav`, `${dir}k2.wav`]);

    // Accepted: outbox-core drops the path, the store drops the file.
    await s.update("k1", (cur) => afterUpload(cur, { kind: "accepted", captureId: "c1" }, 5));
    expect((await s.all())[0]).toMatchObject({ state: "uploaded", captureId: "c1", audioUri: undefined });
    expect(fsMock.__files()).toEqual([`${dir}k2.wav`]);

    await s.delete("k2");
    expect(fsMock.__files()).toEqual([]);
  });

  it("keeps a recording it could not move where it is, and still deletes it with the row", async () => {
    const s = createOutboxStore("user-a");
    fsMock.__addFile("file:///docs/rec.wav");
    fsMock.moveAsync.mockRejectedValueOnce(new Error("disk full"));
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    await s.put(item("k1", { kind: "voice", audioUri: "file:///docs/rec.wav" }));
    expect((await s.all())[0].audioUri).toBe("file:///docs/rec.wav");
    await s.wipe();
    expect(fsMock.__files()).toEqual([]);
    warn.mockRestore();
  });

  it("wipe deletes the user's rows and recordings, never another user's", async () => {
    const a = createOutboxStore("user-a");
    const b = createOutboxStore("user-b");
    fsMock.__addFile("file:///docs/a.wav");
    fsMock.__addFile("file:///docs/b.wav");
    await a.put(item("ka", { kind: "voice", audioUri: "file:///docs/a.wav" }));
    await b.put(item("kb", { kind: "voice", audioUri: "file:///docs/b.wav" }));
    await a.wipe();
    expect(await a.all()).toEqual([]);
    expect(await a.pendingCount()).toBe(0);
    expect(fsMock.__files()).toEqual([`${outboxDir("user-b")}kb.wav`]);
    expect(await b.all()).toHaveLength(1);
  });

  it("keeps a recording's path from Documents, so it is still found after iOS moves the app's container", async () => {
    const s = createOutboxStore("user-a");
    fsMock.__addFile("file:///docs/recording-1.wav");
    await s.put(item("k1", { kind: "voice", text: undefined, audioUri: "file:///docs/recording-1.wav" }));
    expect(rawRows()[0].audio_uri).toBe("outbox/user-a/k1.wav");

    fsMock.__moveDocuments("file:///container-2/Documents/");
    const [moved] = await s.all();
    expect(moved.audioUri).toBe("file:///container-2/Documents/outbox/user-a/k1.wav");
    expect(await uploadCapture(moved)).toMatchObject({ status: 202 });
    expect(fsMock.uploadAsync.mock.calls[0][1]).toBe(moved.audioUri);

    await s.delete("k1");
    expect(fsMock.__files()).toEqual([]);
  });

  it("wipe also deletes the copies sending recordings left in Caches/uploads/", async () => {
    const s = createOutboxStore("user-a");
    fsMock.__addFile("file:///caches/uploads/k0.wav");
    fsMock.__addFile("file:///caches/other.bin");
    await s.wipe();
    expect(fsMock.__files()).toEqual(["file:///caches/other.bin"]);
  });

  it("serialises read-modify-writes on the same row", async () => {
    const s = createOutboxStore("user-a");
    await s.put(item("k1"));
    await Promise.all(
      Array.from({ length: 10 }, () => s.update("k1", (cur) => ({ ...cur, attempts: cur.attempts + 1 }))),
    );
    expect((await s.all())[0].attempts).toBe(10);
  });
});

describe("mobile capture queue", () => {
  function setup() {
    const uploads: OutboxItem[] = [];
    let push: ((data: string) => void) | null = null;
    const transport: CaptureQueueDeps["transport"] = {
      upload: jest.fn(async (i: OutboxItem): Promise<UploadReply> => {
        uploads.push(i);
        return { status: 202, json: { captureId: "cap-1" } };
      }),
      get: jest.fn(async () => ({ status: 200, view: null })),
    };
    const follow: CaptureQueueDeps["follow"] = {
      open: (_id, on) => {
        push = on.message;
        return () => {};
      },
    };
    const clock: CaptureQueueDeps["clock"] = {
      now: () => 1_000,
      sleep: () => new Promise(() => {}),
      online: () => new Promise(() => {}),
      visible: async () => {},
    };
    const made = createMobileQueue("user-a", {
      transport,
      follow,
      clock,
      randomBytes: (n) => new Uint8Array(n).fill(7),
    });
    return { ...made, uploads, send: (view: unknown) => push?.(JSON.stringify(view)) };
  }

  const view = (over: Partial<CaptureResponse> & { status?: string }): CaptureResponse =>
    ({
      capture: {
        id: "cap-1",
        status: over.status ?? "processing",
        transcript: "nasi lemak",
        entries: [],
        decision: {},
      },
      ...over,
    }) as unknown as CaptureResponse;

  it("stores a typed entry, sends it scoped to the app, follows it to saved", async () => {
    const { queue, store, uploads, send } = setup();
    const events: boolean[] = [];
    const off = onCaptureChanged((d) => events.push(d.final));

    await queue.submit({ kind: "text", text: "nasi lemak", appId: "app-1" });
    await flush();
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({ kind: "text", text: "nasi lemak", appId: "app-1" });
    expect(uploads[0].key).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(queue.snapshot()[0]).toMatchObject({ state: "thinking", captureId: "cap-1" });
    expect((await store.all())[0]).toMatchObject({ state: "uploaded", captureId: "cap-1" });

    send(view({ stage: "routed", stageDetail: { app: "Money", table: "Expenses", collectionId: "col-1" } }));
    await flush();
    // Routed is not saved: the card keeps working until the save lands.
    expect(queue.snapshot()[0]).toMatchObject({ state: "thinking", stage: "routed" });
    expect(queue.pending()).toEqual([{ captureId: "cap-1", collectionId: "col-1", heard: "nasi lemak" }]);

    send(view({ status: "saved", collection: { id: "col-1" } as CaptureResponse["collection"] }));
    await flush();
    expect(await store.all()).toEqual([]);
    expect(queue.pending()).toEqual([]);
    expect(queue.snapshot()[0]).toMatchObject({ state: "filed" });
    expect(events).toEqual([false, true]);
    off();
  });
});

describe("the week's count from the queue's answers (round 88)", () => {
  it("counts each accepted upload, and a refusal for the quota as used up, but never one for the minute's burst", async () => {
    const quotaBody = { error: "You've used this week's Entries quota. It resets Monday.", quota: true };
    const burstBody = { error: "Too many entries in a short time. Try again in 5 seconds." };
    const replies: UploadReply[] = [
      { status: 202, json: { captureId: "c1" } },
      { status: 429, json: burstBody, retryAfter: "5" },
      { status: 429, json: quotaBody, retryAfter: "90000" },
    ];
    const upload = jest.fn(async (): Promise<UploadReply> => replies.shift() ?? { status: 0, json: null });
    const made = createMobileQueue("user-count", {
      transport: { upload, get: jest.fn(async () => ({ status: 200, view: null })) },
      follow: { open: () => null },
      clock: {
        now: () => 1_000,
        sleep: () => new Promise(() => {}),
        online: () => new Promise(() => {}),
        visible: async () => {},
      },
      randomBytes: (() => {
        let n = 0;
        return (size: number) => new Uint8Array(size).fill(++n);
      })(),
    });
    const heard: string[] = [];
    const off = onQuotaAnswer((answer) => heard.push(answer));
    for (const text of ["one", "two", "three"]) {
      await made.queue.submit({ kind: "text", text });
      await flush();
    }
    expect(upload).toHaveBeenCalledTimes(3);
    expect(heard).toEqual(["accepted", "full"]);
    // Both refused entries are kept, waiting out the server's Retry-After.
    expect(made.queue.snapshot().map((c) => c.waiting ?? c.state)).toEqual(["thinking", "limited", "limited"]);
    off();
    made.close();
    await made.store.wipe();
  });
});

describe("a closed queue", () => {
  it("never sends again: a sender waking from its retry stops, keeps the entry, and announces nothing", async () => {
    let wake: () => void = () => {};
    const replies: UploadReply[] = [{ status: 0, json: null }];
    const upload = jest.fn(
      async (): Promise<UploadReply> => replies.shift() ?? { status: 202, json: { captureId: "c" } },
    );
    const made = createMobileQueue("user-close", {
      transport: { upload, get: jest.fn(async () => ({ status: 200, view: null })) },
      follow: { open: () => null },
      clock: {
        now: () => 1_000,
        sleep: () => new Promise<void>((resolve) => (wake = resolve)),
        online: () => new Promise(() => {}),
        visible: async () => {},
      },
      randomBytes: (n) => new Uint8Array(n).fill(9),
    });
    const events: boolean[] = [];
    const off = onCaptureChanged((d) => events.push(d.final));

    await made.queue.submit({ kind: "text", text: "nasi lemak" });
    await flush();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(made.queue.snapshot()[0]).toMatchObject({ state: "sending", waiting: "offline" });

    made.close();
    wake();
    await flush();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(made.queue.snapshot()[0]).toMatchObject({ state: "sending", waiting: "signed-out" });
    expect(await made.store.all()).toHaveLength(1);
    expect(events).toEqual([]);
    off();
    await made.store.wipe();
  });

  it("ends its open event streams and does not poll", async () => {
    let shut = 0;
    let push: ((data: string) => void) | null = null;
    const get = jest.fn(async () => ({ status: 200, view: null }));
    const made = createMobileQueue("user-close-2", {
      transport: { upload: jest.fn(async () => ({ status: 202, json: { captureId: "cap-9" } })), get },
      follow: {
        open: (_id, on) => {
          push = on.message;
          return () => void shut++;
        },
      },
      clock: {
        now: () => 1_000,
        sleep: () => new Promise(() => {}),
        online: () => new Promise(() => {}),
        visible: async () => {},
      },
      randomBytes: (n) => new Uint8Array(n).fill(3),
    });
    await made.queue.submit({ kind: "text", text: "teh tarik" });
    await flush();
    expect(push).not.toBeNull();
    made.close();
    await flush();
    expect(shut).toBe(1);
    expect(get).not.toHaveBeenCalled();
    await made.store.wipe();
  });
});

describe("uploadCapture", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("posts JSON {text, appId, key} with the cookie, x-client, x-capture-key and x-capture-version", async () => {
    const fetchMock = jest.fn(
      async () => new Response(JSON.stringify({ captureId: "c9" }), { status: 202, headers: { "retry-after": "5" } }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const reply = await uploadCapture(item("key-12345", { appId: "app-1" }));
    expect(reply).toEqual({ status: 202, json: { captureId: "c9" }, retryAfter: "5" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/capture$/);
    const headers = init.headers as Headers;
    expect(headers.get("x-capture-key")).toBe("key-12345");
    // This build shows a spoken change with its Undo, so the server makes the dock mic's change for it.
    expect(headers.get("x-capture-version")).toBe("1");
    expect(headers.get("x-client")).toBe("ios");
    expect(headers.get("cookie")).toBe("better-auth.session_token=abc");
    expect(headers.get("content-type")).toBe("application/json");
    // recordedAt: when it was typed (the item's createdAt), so an entry sent late is dated when it was made.
    expect(JSON.parse(init.body as string)).toEqual({
      text: "nasi lemak",
      appId: "app-1",
      key: "key-12345",
      recordedAt: "1970-01-01T00:00:00.001Z",
    });
  });

  it("ends the session on a 401 (as apiFetch does) and still hands the queue the answer", async () => {
    const lost = jest.fn();
    const off = onAuthLost(lost);
    globalThis.fetch = jest.fn(
      async () => new Response(JSON.stringify({ error: "Sign in again." }), { status: 401 }),
    ) as unknown as typeof fetch;
    expect(await uploadCapture(item("key-12345"))).toEqual({
      status: 401,
      json: { error: "Sign in again." },
      retryAfter: null,
    });
    expect(await getCapture("cap-1")).toEqual({ status: 401, view: null });
    expect(lost).toHaveBeenCalledTimes(2);
    off();
  });

  it("leaves appId out when the dock has no app", async () => {
    const fetchMock = jest.fn(async () => new Response("{}", { status: 202 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await uploadCapture(item("key-12345"));
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(init.body as string)).toEqual({
      text: "nasi lemak",
      key: "key-12345",
      recordedAt: "1970-01-01T00:00:00.001Z",
    });
  });
});

describe("uploadCapture (a recording)", () => {
  const voice = (over: Partial<OutboxItem> = {}) =>
    item("key-12345", { kind: "voice", text: undefined, audioUri: "file:///docs/outbox/u/key-12345.wav", ...over });
  beforeEach(() => fsMock.__addFile("file:///docs/outbox/u/key-12345.wav"));

  it("posts the file as multipart `audio` with key, appId and recordedAt fields, the cookie, x-client and x-capture-key", async () => {
    fsMock.uploadAsync.mockResolvedValueOnce({
      status: 429,
      body: JSON.stringify({ error: "Too many captures." }),
      headers: { "Retry-After": "30" },
    });
    const reply = await uploadCapture(voice({ appId: "app-1", mime: "audio/wav" }));
    expect(reply).toEqual({ status: 429, json: { error: "Too many captures." }, retryAfter: "30" });
    const [url, uri, options] = fsMock.uploadAsync.mock.calls[0] as unknown as [
      string,
      string,
      FileSystem.FileSystemUploadOptions & FileSystem.UploadOptionsMultipart,
    ];
    expect(url).toMatch(/\/api\/capture$/);
    expect(uri).toBe("file:///docs/outbox/u/key-12345.wav");
    expect(options).toMatchObject({
      httpMethod: "POST",
      uploadType: FileSystem.FileSystemUploadType.MULTIPART,
      sessionType: FileSystem.FileSystemSessionType.BACKGROUND,
      fieldName: "audio",
      mimeType: "audio/wav",
      parameters: { key: "key-12345", appId: "app-1", recordedAt: "1970-01-01T00:00:00.001Z" },
    });
    expect(options.headers).toMatchObject({
      "x-capture-key": "key-12345",
      "x-capture-version": "1",
      "x-client": "ios",
      cookie: "better-auth.session_token=abc",
    });
  });

  it("sends the entry a preview's mic changes as a recordId field", async () => {
    fsMock.uploadAsync.mockResolvedValueOnce({ status: 202, body: '{"captureId":"c8"}', headers: {} });
    await uploadCapture(voice({ recordId: "rec-1" }));
    const options = fsMock.uploadAsync.mock.calls[0][2] as FileSystem.UploadOptionsMultipart;
    expect(options.parameters).toEqual({ key: "key-12345", recordId: "rec-1", recordedAt: "1970-01-01T00:00:00.001Z" });
  });

  it("leaves appId out without an app and reads the capture id from the answer", async () => {
    fsMock.uploadAsync.mockResolvedValueOnce({ status: 202, body: '{"captureId":"c7"}', headers: {} });
    expect(await uploadCapture(voice())).toEqual({ status: 202, json: { captureId: "c7" }, retryAfter: null });
    const options = fsMock.uploadAsync.mock.calls[0][2] as FileSystem.UploadOptionsMultipart;
    expect(options.parameters).toEqual({ key: "key-12345", recordedAt: "1970-01-01T00:00:00.001Z" });
  });

  it("deletes the copy of the recording the upload leaves, whether it is answered or fails", async () => {
    await uploadCapture(voice());
    expect(fsMock.__files()).toEqual(["file:///docs/outbox/u/key-12345.wav"]);

    fsMock.uploadAsync.mockImplementationOnce(async () => {
      fsMock.__addFile("file:///caches/uploads/key-12345.wav");
      throw new Error("The network connection was lost.");
    });
    await expect(uploadCapture(voice())).rejects.toThrow("The network connection was lost.");
    expect(fsMock.__files()).toEqual(["file:///docs/outbox/u/key-12345.wav"]);
  });

  it("rejects an entry whose recording is gone, without sending", async () => {
    expect(await uploadCapture(voice({ audioUri: "file:///docs/outbox/u/gone.wav" }))).toBe(MISSING_RECORDING);
    expect(await uploadCapture(voice({ audioUri: undefined }))).toBe(MISSING_RECORDING);
    expect(fsMock.uploadAsync).not.toHaveBeenCalled();
  });

  it("answers no connection while offline, so the card can say so", async () => {
    (Network.getNetworkStateAsync as jest.Mock).mockResolvedValueOnce({ isConnected: false });
    expect(await uploadCapture(voice())).toEqual({ status: 0, json: null });
    expect(fsMock.uploadAsync).not.toHaveBeenCalled();
  });

  it("ends the session on a 401, as every other call does", async () => {
    const lost = jest.fn();
    const off = onAuthLost(lost);
    fsMock.uploadAsync.mockResolvedValueOnce({ status: 401, body: '{"error":"Sign in again."}', headers: {} });
    expect(await uploadCapture(voice())).toMatchObject({ status: 401, json: { error: "Sign in again." } });
    expect(lost).toHaveBeenCalledTimes(1);
    off();
  });
});

describe("a recording through the queue", () => {
  it("is filed from its file, sent from the outbox folder, and its file deleted once accepted", async () => {
    fsMock.__addFile("file:///docs/ExpoAudio/recording-9.wav");
    const sent: OutboxItem[] = [];
    const made = createMobileQueue("user-v", {
      transport: {
        upload: jest.fn(async (i: OutboxItem): Promise<UploadReply> => {
          sent.push(i);
          return { status: 202, json: { captureId: "cap-v" } };
        }),
        get: jest.fn(async () => ({ status: 200, view: null })),
      },
      follow: { open: () => () => {} },
      clock: {
        now: () => 1_000,
        sleep: () => new Promise(() => {}),
        online: () => new Promise(() => {}),
        visible: async () => {},
      },
      randomBytes: (n) => new Uint8Array(n).fill(5),
    });
    await made.queue.submit({
      kind: "voice",
      file: { uri: "file:///docs/ExpoAudio/recording-9.wav", type: "audio/wav" },
      appId: "app-1",
    });
    await flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: "voice", appId: "app-1", mime: "audio/wav" });
    expect(sent[0].audioUri).toBe(`${outboxDir("user-v")}${sent[0].key}.wav`);
    expect(made.queue.snapshot()[0]).toMatchObject({ kind: "voice", state: "thinking", captureId: "cap-v" });
    expect(await made.store.all()).toEqual([expect.objectContaining({ state: "uploaded", audioUri: undefined })]);
    expect(fsMock.__files()).toEqual([]);
    made.close();
  });
});
