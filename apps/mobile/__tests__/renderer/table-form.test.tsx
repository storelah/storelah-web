import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";

import type { ComponentType, ConfigOf } from "@storelah/shared/registry/components";

import { VIEWS, type Collection, type RenderCtx } from "@/renderer/views";
import { usePendingStore } from "@/store/pending";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

notifyManager.setNotifyFunction((fn) => act(fn));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const sent = () =>
  fetchMock.mock.calls.map(([url, init]: [string, RequestInit | undefined]) => ({
    path: url.replace(/^https?:\/\/[^/]+/, ""),
    method: init?.method ?? "GET",
    body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
  }));

const ISO = "2026-10-01T00:00:00Z";
const col = {
  id: "col-1",
  appId: "app-1",
  key: "bills",
  label: "Bills",
  description: "",
  dateFieldKey: null,
  position: 0,
  createdAt: ISO,
  fields: [
    {
      id: "f1",
      key: "payee",
      label: "Payee",
      type: "text",
      options: {},
      required: false,
      description: "",
      position: 0,
    },
    {
      id: "f2",
      key: "amount",
      label: "Amount",
      type: "currency",
      options: { currency: "MYR" },
      required: false,
      description: "",
      position: 1,
    },
    {
      id: "f3",
      key: "status",
      label: "Status",
      type: "select",
      options: {
        choices: [
          { value: "due", label: "Due" },
          { value: "paid", label: "Paid" },
        ],
      },
      required: false,
      description: "",
      position: 2,
    },
    {
      id: "f4",
      key: "auto",
      label: "Autopay",
      type: "boolean",
      options: {},
      required: false,
      description: "",
      position: 3,
    },
  ],
} as unknown as Collection;

function ctxFor<C>(config: C, over: Partial<RenderCtx<C>> = {}): RenderCtx<C> {
  return {
    componentId: "k1",
    slug: "home",
    title: "Bills table",
    config,
    col,
    today: "2026-10-16",
    field: (k) => (k ? col.fields.find((x) => x.key === k) : undefined),
    filters: [],
    f: [],
    ...over,
  };
}

let client: QueryClient;
function draw<K extends ComponentType>(type: K, data: unknown, ctx: RenderCtx<ConfigOf<K>>) {
  const { Render } = VIEWS[type] as unknown as { Render: (p: { data: unknown; ctx: unknown }) => ReactNode };
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Render data={data} ctx={ctx} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  usePendingStore.getState().clear();
});
afterEach(() => client?.clear());

describe("table view", () => {
  const page = {
    rows: [{ id: "r1", seq: 7, data: { payee: "TNB", amount: 120, status: "paid" }, source: "voice" }],
    nextCursor: "n1",
  };

  it("draws its columns from the first page the batch sent, loads more under the page filters", async () => {
    fetchMock.mockResolvedValueOnce(
      json(200, { rows: [{ id: "r2", seq: 6, data: { payee: "Unifi" }, source: "form" }], nextCursor: null }),
    );
    draw(
      "table",
      { initial: page, total: 2, pending: [{ captureId: "cap", transcript: "water bill 40" }] },
      ctxFor({ collection: "bills", columns: ["payee", "status"] }, { f: ["bills.status:paid"] }),
    );
    expect(screen.getByText("TNB")).toBeOnTheScreen();
    expect(screen.getByText("Paid")).toBeOnTheScreen();
    // Only the configured columns.
    expect(screen.queryByText("Amount")).toBeNull();
    // An entry still being saved draws no row (no loading row in any list).
    expect(screen.queryByText("Saving… “water bill 40”")).toBeNull();
    expect(screen.getByTestId("card-k1-count")).toHaveTextContent("Showing 1 of 2 entries");
    // The seeded page is not fetched again.
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.press(screen.getByTestId("card-k1-more"));
    await screen.findByText("Unifi");
    expect(sent()[0].path).toBe("/api/components/k1/rows?cursor=n1&f=bills.status%3Apaid");
    expect(screen.getByTestId("card-k1-count")).toHaveTextContent("2 entries");
    // No selection on a table component: rows are not buttons.
    expect(screen.queryByTestId("row-r1")).toBeNull();
  });

  it("shows no pending rows, this phone's own included", () => {
    usePendingStore.getState().add({ captureId: "mine", collectionId: "col-1", heard: "gas 30" });
    draw("table", { initial: page, total: 1 }, ctxFor({ collection: "bills", columns: ["payee"] }));
    expect(screen.queryByText(/^Saving…/)).toBeNull();
  });
});

describe("form view", () => {
  it("draws the form's own fields and label, posting the chosen values", async () => {
    fetchMock.mockResolvedValue(json(200, { ok: true, id: "new" }));
    draw(
      "form",
      null,
      ctxFor(
        { collection: "bills", fields: ["status", "amount", "auto"], submitLabel: "Log bill" },
        { title: "New bill" },
      ),
    );
    expect(screen.getByText("New bill")).toBeOnTheScreen();
    expect(screen.getByText("Amount (MYR)")).toBeOnTheScreen();
    expect(screen.queryByText("Payee")).toBeNull();
    fireEvent.press(screen.getByTestId("form-k1-status-due"));
    expect(screen.getByTestId("form-k1-status-due").props.accessibilityState).toMatchObject({ checked: true });
    fireEvent.changeText(screen.getByTestId("form-k1-amount"), "40.50");
    fireEvent(screen.getByTestId("form-k1-auto"), "valueChange", true);
    fireEvent.press(screen.getByRole("button", { name: "Log bill" }));
    await screen.findByTestId("form-k1-saved");
    expect(sent()[0]).toEqual({
      path: "/api/records",
      method: "POST",
      body: { collectionId: "col-1", data: { status: "due", amount: 40.5, auto: true } },
    });
  });

  it("shows the server's refusal that is about no field as the form's message", async () => {
    fetchMock.mockResolvedValue(json(400, { ok: false, errors: ["This table is full."] }));
    draw("form", null, ctxFor({ collection: "bills" }));
    fireEvent.changeText(screen.getByTestId("form-k1-payee"), "TNB");
    fireEvent.press(screen.getByTestId("form-k1-submit"));
    await waitFor(() => expect(screen.getByTestId("form-k1-error")).toHaveTextContent("This table is full."));
  });
});
