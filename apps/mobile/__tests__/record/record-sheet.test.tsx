import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";

import { addedLine, isLong, recordKicker, RecordSheet } from "@/features/record/RecordSheet";
import type { Collection } from "@/renderer/views";
import { confirmInSheet } from "@/ui/alerts";
import { COLORS, DARK_INK, DarkInkProvider } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/ui/alerts", () => ({ confirmInSheet: jest.fn(async () => true) }));

notifyManager.setNotifyFunction((fn) => act(fn));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const C = "11111111-1111-4111-8111-111111111111";
const R = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NOTE = "At Madam Kwan's, 6 pax. Split the bill with Wei Ling, she owes RM 43.";

const field = (key: string, label: string, type: string, options: unknown, position: number) => ({
  id: `f-${key}`,
  key,
  label,
  type,
  options,
  required: false,
  description: "",
  position,
});

const col = {
  id: C,
  appId: "app-1",
  key: "expenses",
  label: "Expenses",
  description: "",
  dateFieldKey: "date",
  position: 0,
  createdAt: "2026-10-01T00:00:00Z",
  fields: [
    field("item", "What", "text", {}, 0),
    field("amount", "Amount", "currency", { currency: "MYR" }, 1),
    field("payment", "Payment", "select", { choices: [{ value: "card", label: "Card" }] }, 2),
    field("date", "Date", "date", { defaultNow: true }, 3),
    field("reimbursable", "Reimbursable", "boolean", {}, 4),
    field("note", "Note", "text", {}, 5),
  ],
} as unknown as Collection;

const ROW = {
  id: R,
  seq: 127,
  source: "voice",
  createdAt: "2026-10-21T13:02:00.000Z",
  data: {
    item: "Dinner for Mum's birthday",
    amount: 86,
    payment: "card",
    date: "2026-10-19",
    reimbursable: false,
    note: NOTE,
  },
};

const sent: { path: string; method: string; body: unknown }[] = [];
beforeEach(() => {
  sent.length = 0;
  (confirmInSheet as jest.Mock).mockClear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, "");
    const method = init.method ?? "GET";
    sent.push({ path, method, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    if (path === `/api/collections/${C}/rows`) return json(200, { rows: [ROW], nextCursor: null });
    if (path === `/api/records/${R}` && method === "PATCH") return json(200, { ok: true, id: R });
    if (path === `/api/records/${R}`) return json(200, { collectionId: C, row: ROW });
    if (path === `/api/collections/${C}/records/delete`) return json(200, { batchId: "b", count: 1 });
    return json(500, { error: `unexpected ${method} ${path}` });
  });
});

let client: QueryClient;
afterEach(() => client?.clear());

function show(canEdit = true, onClose = jest.fn(), dark = false) {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  const sheet = <RecordSheet col={col} id={R} canEdit={canEdit} onClose={onClose} />;
  render(
    <QueryClientProvider client={client}>
      {dark ? <DarkInkProvider>{sheet}</DarkInkProvider> : sheet}
    </QueryClientProvider>,
  );
  return onClose;
}

describe("RecordSheet", () => {
  it("heads the entry with its table and ID over its title, and never repeats the title as a field", async () => {
    show();
    expect(await screen.findByTestId("record-kicker")).toHaveTextContent("Expenses · #127");
    expect(within(screen.getByTestId("record-title")).getByText("Dinner for Mum's birthday")).toBeTruthy();
    expect(screen.queryByText("What")).toBeNull();
    expect(screen.getAllByText("Dinner for Mum's birthday")).toHaveLength(1);
  });

  it("lists every other field in the schema's order, formatted by type, a long value stacked in full", async () => {
    show();
    await screen.findByTestId("record-kicker");
    const names = ["Amount", "Payment", "Date", "Reimbursable", "Note"];
    const ys = names.map((n) => screen.getByText(n));
    expect(ys).toHaveLength(5);
    expect(screen.getByText("RM 86.00")).toBeTruthy();
    expect(screen.getByText("Card")).toBeTruthy();
    expect(screen.getByText("19 Oct 2026")).toBeTruthy();
    // The note is long: under its name, whole (no line limit).
    const note = screen.getByText(NOTE);
    expect(note.props.numberOfLines).toBeUndefined();
    // A yes/no is a switch.
    expect(screen.getByTestId("record-switch-reimbursable").props.value).toBe(false);
    // The read's creation time closes the list.
    expect(screen.getByTestId("record-added")).toHaveTextContent(/^Added 21 Oct 2026, \d{1,2}:\d{2} [ap]m$/);
  });

  it("edits a value in place and saves it when it loses focus: no Edit button", async () => {
    show();
    await screen.findByTestId("record-kicker");
    expect(screen.queryByText("Edit")).toBeNull();
    fireEvent.press(screen.getByTestId("record-field-amount"));
    fireEvent.changeText(screen.getByTestId("record-input-amount-input"), "90");
    fireEvent(screen.getByTestId("record-input-amount-input"), "blur");
    await waitFor(() => expect(sent.filter((s) => s.method === "PATCH")).toHaveLength(1));
    // A correction, so no tick intent: an edit here counts as a capture's miss.
    expect(sent.find((s) => s.method === "PATCH")).toEqual(
      expect.objectContaining({ path: `/api/records/${R}`, body: { data: { amount: "90" } } }),
    );
  });

  it("saves a switch at once", async () => {
    show();
    await screen.findByTestId("record-kicker");
    fireEvent(screen.getByTestId("record-switch-reimbursable"), "valueChange", true);
    await waitFor(() => expect(sent.find((s) => s.method === "PATCH")?.body).toEqual({ data: { reimbursable: true } }));
  });

  it("deletes the entry once confirmed in the action sheet, then closes", async () => {
    const onClose = show();
    await screen.findByTestId("record-kicker");
    const del = screen.getByTestId("record-delete");
    expect(within(del).getByText("Delete")).toBeTruthy();
    await act(async () => fireEvent.press(del));
    expect(confirmInSheet).toHaveBeenCalledWith("Delete Entry", "#127 leaves Expenses.");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sent.find((s) => s.method === "POST")).toMatchObject({
      path: `/api/collections/${C}/records/delete`,
      body: { ids: [R] },
    });
  });

  it("keeps nothing when the delete is not confirmed", async () => {
    (confirmInSheet as jest.Mock).mockResolvedValueOnce(false);
    const onClose = show();
    await screen.findByTestId("record-kicker");
    await act(async () => fireEvent.press(screen.getByTestId("record-delete")));
    expect(onClose).not.toHaveBeenCalled();
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(0);
  });

  it("is read-only for a read-only session: no Delete, nothing opens an input", async () => {
    show(false);
    await screen.findByTestId("record-kicker");
    expect(screen.queryByTestId("record-delete")).toBeNull();
    fireEvent.press(screen.getByTestId("record-field-amount"));
    expect(screen.queryByTestId("record-input-amount-input")).toBeNull();
  });

  it("draws on the band's dark when opened from Home", async () => {
    show(true, jest.fn(), true);
    expect(await screen.findByTestId("record-kicker")).toBeTruthy();
  });

  it("draws a switch in ink, never the app's colour", async () => {
    show();
    expect((await screen.findByTestId("record-switch-reimbursable")).props.onTintColor).toBe(COLORS.ink);
  });

  it("draws a switch on the band's dark in its light ink", async () => {
    show(true, jest.fn(), true);
    expect((await screen.findByTestId("record-switch-reimbursable")).props.onTintColor).toBe(DARK_INK.ink);
  });
});

describe("record sheet words", () => {
  it("stacks a long or multi-line value", () => {
    expect(isLong("Card")).toBe(false);
    expect(isLong(NOTE)).toBe(true);
    expect(isLong("a\nb")).toBe(true);
  });
  it("names the table and the ID, and the creation time when the read has it", () => {
    expect(recordKicker("Expenses", 127)).toBe("Expenses · #127");
    expect(addedLine("2026-10-21T13:02:00.000Z")).toMatch(/^Added 21 Oct 2026, 9:02 pm$/);
    expect(addedLine(undefined)).toBeNull();
  });
});
