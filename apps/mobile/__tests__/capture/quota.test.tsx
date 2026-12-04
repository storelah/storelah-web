// The weekly Entries quota as the phone knows it (round 88; features/capture/quota.ts): read from me, counted up as
// uploads are accepted, set to the limit by a refusal for the quota, nothing used once the week has reset, and me read
// again when the app comes back to the front, all without asking the server before a recording.
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import type { MeResponse } from "@storelah/shared/api/contracts";

import {
  countAnswer,
  entriesQuota,
  moreWhen,
  noteUploadReply,
  onQuotaAnswer,
  quotaAnswer,
  quotaFull,
  usedNow,
  usedUpWords,
  type Usage,
} from "@/features/capture/quota";
import { apiFetch } from "@/lib/api/client";
import { qk } from "@/lib/api/queries/keys";
import { useMe } from "@/lib/api/queries/me";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/api/client", () => ({ ...jest.requireActual("@/lib/api/client"), apiFetch: jest.fn() }));

/** Monday 7 Dec 2026, 00:00 in Kuala Lumpur: when this week's quota resets. */
const RESETS = "2026-12-06T16:00:00.000Z";
/** Saturday 5 Dec 2026, noon in Kuala Lumpur. */
const SATURDAY = Date.parse("2026-12-05T04:00:00.000Z");
/** Sunday 6 Dec 2026, 10 pm in Kuala Lumpur. */
const SUNDAY_NIGHT = Date.parse("2026-12-06T14:00:00.000Z");

const entries = (used: number, limit = 200): Usage => ({
  quota: "ingest",
  label: "Entries",
  used,
  limit,
  resetsAt: RESETS,
});
const build: Usage = { quota: "build", label: "Build", used: 3, limit: 200, resetsAt: RESETS };
const me = (usage: Usage[]): MeResponse => ({
  signedIn: true,
  admitted: true,
  gate: false,
  user: { id: "user-a", name: "Lim", email: "lim@example.com", image: null, role: "user" },
  readOnly: false,
  usage,
});

describe("what the phone knows of the week", () => {
  it("reads the Entries quota from me, none when it is off or not read yet", () => {
    expect(entriesQuota(me([build, entries(12)]))).toEqual(entries(12));
    expect(entriesQuota(me([build, entries(0, 0)]))).toBeNull();
    expect(entriesQuota(undefined)).toBeNull();
  });

  it("is full at the limit, and counts nothing used once the week has reset", () => {
    expect(quotaFull(me([entries(199)]), SATURDAY)).toBeNull();
    expect(quotaFull(me([entries(200)]), SATURDAY)).toEqual(entries(200));
    expect(quotaFull(me([entries(0, 0)]), SATURDAY)).toBeNull();
    expect(usedNow(entries(200), SATURDAY)).toBe(200);
    expect(usedNow(entries(200), Date.parse(RESETS))).toBe(0);
    expect(quotaFull(me([entries(200)]), Date.parse(RESETS) + 1)).toBeNull();
  });

  it("words the limit and when more come in the app's day words", () => {
    expect(usedUpWords(entries(200))).toBe("You've used this week's 200 entries");
    expect(usedUpWords(entries(0, 1000))).toBe("You've used this week's 1,000 entries");
    expect(moreWhen(RESETS, SATURDAY)).toBe("on Monday");
    expect(moreWhen(RESETS, SUNDAY_NIGHT)).toBe("tomorrow");
  });
});

describe("an upload's answer", () => {
  const quotaBody = {
    error: "You've used this week's Entries quota. It resets Monday.",
    retryAfter: 9_000,
    quota: true,
  };
  const burstBody = { error: "Too many entries in a short time. Try again in 5 seconds.", retryAfter: 5 };

  it("counts one accepted, and a refusal for the quota (never the minute's burst) as used up", () => {
    expect(quotaAnswer({ status: 202, json: { captureId: "c1" } })).toBe("accepted");
    expect(quotaAnswer({ status: 429, json: quotaBody, retryAfter: "9000" })).toBe("full");
    expect(quotaAnswer({ status: 429, json: burstBody, retryAfter: "5" })).toBeNull();
    expect(quotaAnswer({ status: 503, json: null })).toBeNull();
    expect(quotaAnswer({ status: 0, json: null })).toBeNull();
  });

  it("is told to the listeners only when it moves the count", () => {
    const heard: string[] = [];
    const off = onQuotaAnswer((a) => heard.push(a));
    noteUploadReply({ status: 202, json: { captureId: "c1" } });
    noteUploadReply({ status: 429, json: burstBody, retryAfter: "5" });
    noteUploadReply({ status: 429, json: quotaBody, retryAfter: "9000" });
    off();
    noteUploadReply({ status: 202, json: { captureId: "c2" } });
    expect(heard).toEqual(["accepted", "full"]);
  });

  it("moves the count in me's cache: one more when accepted; the limit, and me read again, when refused", async () => {
    const client = new QueryClient();
    client.setQueryData(qk.me, me([build, entries(198)]));
    const read = jest.spyOn(client, "invalidateQueries");
    countAnswer(client, "accepted");
    expect(client.getQueryData<MeResponse>(qk.me)?.usage).toEqual([build, entries(199)]);
    expect(read).not.toHaveBeenCalled();
    countAnswer(client, "full");
    expect(client.getQueryData<MeResponse>(qk.me)?.usage).toEqual([build, entries(200)]);
    expect(read).toHaveBeenCalledWith({ queryKey: qk.me });
  });

  it("leaves a quota that is off, and a me not read yet, alone", () => {
    const client = new QueryClient();
    countAnswer(client, "accepted");
    expect(client.getQueryData(qk.me)).toBeUndefined();
    client.setQueryData(qk.me, me([entries(4, 0)]));
    countAnswer(client, "accepted");
    expect(client.getQueryData<MeResponse>(qk.me)?.usage).toEqual([entries(4, 0)]);
  });
});

describe("me, read when the app starts and again when it comes back to the front", () => {
  afterEach(() => focusManager.setFocused(undefined));

  it("reads me on start and again on the app's return, so the count is the server's then", async () => {
    const fetch = apiFetch as jest.Mock;
    fetch.mockResolvedValueOnce(me([entries(10)])).mockResolvedValue(me([entries(37)]));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, unmount } = renderHook(() => useMe(), { wrapper });
    await waitFor(() => expect(result.current.data?.usage).toEqual([entries(10)]));
    expect(fetch).toHaveBeenCalledTimes(1);

    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await waitFor(() => expect(result.current.data?.usage).toEqual([entries(37)]));
    expect(fetch).toHaveBeenCalledTimes(2);
    unmount();
  });
});
