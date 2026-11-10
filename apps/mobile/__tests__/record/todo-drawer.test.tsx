// To-do's drawer (`poc.html` tdSheet): "New to-do" and "Edit to-do", its List chips moving a row between Work and
// Personal, Type for Work only, When as a day and a time with "No date", and "Say what it is." for an empty What.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { appConfigOf } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";

import { useFlowToast } from "@/features/numbers/FlowToast";
import { RowDrawer, type DrawerTarget } from "@/features/record/RowDrawer";
import type { AppBundle } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

const SLUG = "todo";
const bundle = {
  app: { slug: SLUG, name: "To-do", config: appConfigOf(TO_DO_SPEC), templateSlug: "todo" },
  today: "2026-11-15",
  components: [],
  collections: TO_DO_SPEC.collections.map((c) => ({
    id: `col-${c.key}`,
    key: c.key,
    label: c.label,
    writePolicy: "open",
    signedFieldKey: null,
    dateFieldKey: "date",
    fields: c.fields,
  })),
} as unknown as AppBundle;
const col = (key: string) => bundle.collections.find((c) => c.key === key)!;

const callMum = {
  id: "p1",
  seq: 1,
  source: "voice",
  data: { what: "Call Mum", date: "2026-11-15", time: "20:00", done: false },
  createdAt: "2026-11-14T00:40:00.000Z",
};
const sent = () =>
  fetchMock.mock.calls
    .map(([url, init]) => [String(url).replace(/^https?:\/\/[^/]+/, ""), init as RequestInit | undefined] as const)
    .filter(([, init]) => init?.method === "POST" || init?.method === "PATCH")
    .map(([path, init]) => ({ path, method: init!.method, body: JSON.parse(String(init!.body)) as unknown }));

function draw(table: string, target: DrawerTarget) {
  fetchMock.mockImplementation(
    async () =>
      new Response(JSON.stringify({ ok: true, id: "new" }), { headers: { "content-type": "application/json" } }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } },
  });
  client.setQueryData(qk.collectionRows("col-personal"), {
    pages: [{ rows: [callMum], nextCursor: null }],
    pageParams: [null],
  });
  const onClose = jest.fn();
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        <RowDrawer bundle={bundle} col={col(table)} target={target} canEdit onClose={onClose} />
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  return onClose;
}

beforeEach(() => {
  fetchMock.mockReset();
  useFlowToast.getState().clear();
});

test("a new to-do starts in its list: What, List, Type for Work only, then When with No date", () => {
  draw("personal", { kind: "add" });
  expect(screen.getByText("New to-do")).toBeTruthy();
  expect(screen.getByPlaceholderText("Dentist")).toBeTruthy();
  expect(screen.getByTestId("row-list-personal").props.accessibilityState).toMatchObject({ selected: true });
  expect(screen.queryByText("Type")).toBeNull();
  expect(screen.getByTestId("row-when-none").props.accessibilityState).toMatchObject({ selected: true });
  fireEvent.press(screen.getByTestId("row-list-work"));
  expect(screen.getByText("Type")).toBeTruthy();
  expect(screen.getByTestId("row-type-task").props.accessibilityState).toMatchObject({ selected: true });
});

test("an empty What says what to do, and a new one is saved to the list picked", async () => {
  const onClose = draw("personal", { kind: "add" });
  fireEvent.press(screen.getByTestId("row-list-work"));
  fireEvent.press(screen.getByTestId("row-save"));
  expect(screen.getByText("Say what it is.")).toBeTruthy();
  fireEvent.changeText(screen.getByTestId("row-what"), "Book flights to Penang");
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(sent()).toEqual([
    {
      path: "/api/records",
      method: "POST",
      // No day, by the person's own choice: sent as none, so the server leaves it undated rather than dating it today.
      body: { collectionId: "col-work", data: { what: "Book flights to Penang", type: "task", date: null, time: "" } },
    },
  ]);
  expect(useFlowToast.getState().message).toBe("Saved to Work");
});

test("Edit to-do moves it to the list picked, a Personal one to Work as a Task, and says Saved", async () => {
  const onClose = draw("personal", { kind: "row", id: "p1" });
  expect(await screen.findByText("Edit to-do")).toBeTruthy();
  expect(screen.getByDisplayValue("Call Mum")).toBeTruthy();
  expect(screen.getByText("15 Nov 2026")).toBeTruthy();
  expect(screen.getByText("8 pm")).toBeTruthy();
  fireEvent.press(screen.getByTestId("row-list-work"));
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(sent()).toEqual([
    {
      path: "/api/records/p1",
      method: "PATCH",
      body: { data: { what: "Call Mum", type: "task", date: "2026-11-15", time: "20:00" }, collectionId: "col-work" },
    },
  ]);
  expect(useFlowToast.getState().message).toBe("Saved");
});

test("No date clears the day and the time", async () => {
  const onClose = draw("personal", { kind: "row", id: "p1" });
  await screen.findByText("Edit to-do");
  fireEvent.press(screen.getByTestId("row-when-none"));
  expect(screen.getByText("Date")).toBeTruthy();
  expect(screen.getByText("Time")).toBeTruthy();
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(sent()[0].body).toEqual({ data: { what: "Call Mum", date: null, time: "" } });
});

test("a time with no day is saved on today", async () => {
  callMum.data = { what: "Call Mum", time: "20:00", done: false } as typeof callMum.data;
  const onClose = draw("personal", { kind: "row", id: "p1" });
  await screen.findByText("Edit to-do");
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(sent()[0].body).toEqual({ data: { what: "Call Mum", date: "2026-11-15", time: "20:00" } });
});

/** The server's answer to the PATCH, held until the test lets it go. */
function holdPatch() {
  let answer!: (r: Response) => void;
  const ok = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
    init?.method === "PATCH"
      ? new Promise<Response>((r) => (answer = r))
      : ok({ ok: true, id: "new", rows: [], nextCursor: null }),
  );
  return (status: number, body: unknown) =>
    answer(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
}

/** What the drawer read: every GET it sent. */
const got = () =>
  fetchMock.mock.calls
    .filter(([, init]) => ((init as RequestInit | undefined)?.method ?? "GET") === "GET")
    .map(([url]) => String(url).replace(/^https?:\/\/[^/]+/, ""));

test("a done to-do no page read holds opens with one read, by its id, however long its list", async () => {
  const investor = {
    id: "w-done",
    seq: 1203,
    source: "voice",
    data: { what: "Investor call", type: "meeting", date: "2026-11-12", time: "11:00", done: true },
    createdAt: "2026-11-09T02:12:00.000Z",
  };
  draw("work", { kind: "row", id: "w-done" });
  fetchMock.mockImplementation(
    async () =>
      new Response(JSON.stringify({ collectionId: "col-work", row: investor }), {
        headers: { "content-type": "application/json" },
      }),
  );
  expect(await screen.findByText("Edit to-do")).toBeTruthy();
  expect(screen.getByDisplayValue("Investor call")).toBeTruthy();
  expect(got()).toEqual(["/api/records/w-done"]);
});

test("a to-do the server has none of says it's gone", async () => {
  draw("work", { kind: "row", id: "w-gone" });
  fetchMock.mockImplementation(
    async () =>
      new Response(JSON.stringify({ error: "Entry not found" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      }),
  );
  expect(await screen.findByTestId("row-drawer-missing")).toHaveTextContent("This row is not here any more.");
});

test("a move keeps its drawer on the to-do while it's saved: it never says it's loading or gone", async () => {
  callMum.data = { what: "Call Mum", date: "2026-11-15", time: "20:00", done: false };
  const onClose = draw("personal", { kind: "row", id: "p1" });
  await screen.findByText("Edit to-do");
  const answer = holdPatch();
  fireEvent.press(screen.getByTestId("row-list-work"));
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(sent()).toHaveLength(1));
  // The row has left Personal's pages, and the drawer is still the form being saved, looking for nothing.
  expect(screen.getByText("Edit to-do")).toBeTruthy();
  expect(screen.queryByTestId("row-drawer-missing")).toBeNull();
  expect(screen.queryByTestId("row-drawer-loading")).toBeNull();
  await act(async () => answer(200, { ok: true, id: "p1" }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(got()).toEqual([]);
});

test("a move the server refuses keeps what was typed, and says why", async () => {
  callMum.data = { what: "Call Mum", date: "2026-11-15", time: "20:00", done: false };
  const onClose = draw("personal", { kind: "row", id: "p1" });
  await screen.findByText("Edit to-do");
  const answer = holdPatch();
  fireEvent.changeText(screen.getByTestId("row-what"), "Call Mum and Dad");
  fireEvent.press(screen.getByTestId("row-list-work"));
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(sent()).toHaveLength(1));
  await act(async () => answer(409, { error: "An entry moves only to another table of its app." }));
  expect(await screen.findByText("An entry moves only to another table of its app.")).toBeTruthy();
  expect(screen.getByDisplayValue("Call Mum and Dad")).toBeTruthy();
  expect(screen.getByTestId("row-list-work").props.accessibilityState).toMatchObject({ selected: true });
  expect(screen.queryByTestId("row-drawer-missing")).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
});
