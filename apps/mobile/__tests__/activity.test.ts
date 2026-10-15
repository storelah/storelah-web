import { renderHook } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";

import { apiPost } from "@/lib/api/client";
import { SEND_EVERY_TICKS, TICK_MS, useActivityHeartbeat } from "@/lib/activity";

jest.mock("@/lib/api/client", () => ({ apiPost: jest.fn(async () => null) }));

const post = apiPost as jest.Mock;
let onChange: ((s: AppStateStatus) => void) | undefined;
const remove = jest.fn();

beforeEach(() => {
  jest.useFakeTimers();
  post.mockClear();
  Object.defineProperty(AppState, "currentState", { value: "active", configurable: true, writable: true });
  jest.spyOn(AppState, "addEventListener").mockImplementation((_e, cb) => {
    onChange = cb as (s: AppStateStatus) => void;
    return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("useActivityHeartbeat", () => {
  it("sends the foreground time once every four ticks", () => {
    renderHook(() => useActivityHeartbeat(true));
    jest.advanceTimersByTime(TICK_MS * (SEND_EVERY_TICKS - 1));
    expect(post).not.toHaveBeenCalled();
    jest.advanceTimersByTime(TICK_MS);
    expect(post).toHaveBeenCalledWith("/api/activity", { seconds: 60 });
  });

  it("flushes when the app goes to the background, and counts nothing there", () => {
    renderHook(() => useActivityHeartbeat(true));
    jest.advanceTimersByTime(TICK_MS * 2);
    (AppState as { currentState: string }).currentState = "background";
    onChange?.("background");
    expect(post).toHaveBeenCalledWith("/api/activity", { seconds: 30 });
    jest.advanceTimersByTime(TICK_MS * SEND_EVERY_TICKS * 2);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("swallows a failed send, and does nothing when disabled", async () => {
    post.mockRejectedValueOnce(new Error("offline"));
    const { unmount } = renderHook(() => useActivityHeartbeat(true));
    jest.advanceTimersByTime(TICK_MS * SEND_EVERY_TICKS);
    await Promise.resolve();
    unmount();
    expect(remove).toHaveBeenCalled();

    post.mockClear();
    renderHook(() => useActivityHeartbeat(false));
    jest.advanceTimersByTime(TICK_MS * SEND_EVERY_TICKS);
    expect(post).not.toHaveBeenCalled();
  });
});
