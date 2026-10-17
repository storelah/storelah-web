import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import type { CaptureCard } from "@storelah/shared/capture/queue-core";

import { FreshRemoveButton, NOT_REMOVED, REMOVE_LABEL, REMOVED, useRemoveFresh } from "@/renderer/FreshRemove";
import { FRESH_MS, FRESH_WINDOW_MS, savedRecords, useFreshRow, useFreshStore } from "@/store/fresh";
import { QuietToast } from "@/ui/Toast";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

notifyManager.setNotifyFunction((fn) => act(fn));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const COL = "col-1";
const R1 = "rec-1";

beforeEach(() => {
  fetchMock.mockReset();
  useFreshStore.getState().clear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("savedRecords", () => {
  const card = (over: Partial<CaptureCard>): CaptureCard =>
    ({ key: "k", kind: "voice", heard: "", state: "filed", createdAt: 0, ...over }) as CaptureCard;
  const result = (ids: string[]) => ({ capture: { recordIds: ids } }) as unknown as CaptureCard["result"];

  it("lists the records of live saved captures only", () => {
    expect(
      savedRecords([
        card({ result: result(["a", "b"]) }),
        card({ result: result(["late"]), late: true }),
        card({ state: "thinking" }),
        card({ state: "failed", result: result(["x"]) }),
      ]),
    ).toEqual(["a", "b"]);
  });
});

describe("useFreshRow", () => {
  it("offers the × for FRESH_MS after the entry is saved, then not", () => {
    jest.useFakeTimers({ now: 100_000 });
    const { result } = renderHook(() => useFreshRow(R1));
    expect(result.current).toBe(false);
    act(() => useFreshStore.getState().mark([R1], Date.now()));
    expect(result.current).toBe(true);
    act(() => jest.advanceTimersByTime(FRESH_MS - 1));
    expect(result.current).toBe(true);
    act(() => jest.advanceTimersByTime(1));
    expect(result.current).toBe(false);
  });

  it("offers nothing for a row that first appears long after its save", () => {
    jest.useFakeTimers({ now: 100_000 });
    useFreshStore.getState().mark([R1], Date.now() - FRESH_WINDOW_MS - 1);
    const { result } = renderHook(() => useFreshRow(R1));
    expect(result.current).toBe(false);
  });

  it("stops offering it once the entry is removed", () => {
    useFreshStore.getState().mark([R1], Date.now());
    const { result } = renderHook(() => useFreshRow(R1));
    expect(result.current).toBe(true);
    act(() => useFreshStore.getState().forget(R1));
    expect(result.current).toBe(false);
  });
});

function Harness() {
  const fresh = useRemoveFresh(COL);
  return (
    <>
      {fresh.gone.has(R1) ? null : <FreshRemoveButton onPress={() => fresh.remove(R1)} testID="remove" />}
      {fresh.toast ? <QuietToast message={fresh.toast} testID="toast" /> : null}
    </>
  );
}

function renderHarness() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return render(<Harness />, { wrapper });
}

const deletes = () =>
  fetchMock.mock.calls
    .filter(([url, init]: [string, RequestInit | undefined]) => init?.method === "POST" && url.endsWith("/delete"))
    .map(([url, init]: [string, RequestInit]) => ({
      path: url.replace(/^https?:\/\/[^/]+/, ""),
      body: JSON.parse(String(init.body)),
    }));

describe("removing a new entry", () => {
  it("deletes it on the server, takes the row away and says so quietly", async () => {
    fetchMock.mockImplementation(async () => json(200, { batchId: "b1", count: 1 }));
    useFreshStore.getState().mark([R1], Date.now());
    renderHarness();
    fireEvent.press(screen.getByRole("button", { name: REMOVE_LABEL }));
    expect(screen.queryByTestId("remove")).toBeNull();
    expect(screen.getByText(REMOVED)).toBeTruthy();
    expect(useFreshStore.getState().saved[R1]).toBeUndefined();
    await waitFor(() =>
      expect(deletes()).toEqual([{ path: `/api/collections/${COL}/records/delete`, body: { ids: [R1] } }]),
    );
  });

  it("puts the row back when the server refuses", async () => {
    fetchMock.mockImplementation(async () => json(500, { error: "No." }));
    renderHarness();
    fireEvent.press(screen.getByRole("button", { name: REMOVE_LABEL }));
    await waitFor(() => expect(screen.getByText(NOT_REMOVED)).toBeTruthy());
    expect(screen.getByTestId("remove")).toBeTruthy();
  });
});
