// To-do's drawer (`poc.html` tdSheet, R44 §2 and §5, round 45): "New to-do" and "Edit to-do", What then Notes, its List
// row's pull-down moving a row between Work and Personal, Priority on both lists (round 51: Normal for a new one, in
// place of Work's type), "Due date" as one row opening Date and Time switches, every field under its label, and "Say
// what it is." for an empty What. A to-do opens as its preview first (tdView, round 45): a white card (round 81),
// To-do's badge and Close on top; under it the tick and title, its notes, then one badge, when it's due (round 97), and
// a foot of Edit by voice with "View info" trailing (its list, priority and times). Expand opens its page (round 96),
// its foot reading Cancel and Done, each closing it onto where it was opened; a row opened with `edit` turns the card
// into its form in place, and Cancel comes back to the preview. The preview floats as a card (round 46b); a new
// to-do's form is a drawer from the bottom.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Dimensions, Keyboard, StyleSheet, type KeyboardEvent } from "react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { appConfigOf } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";

import { markChange, useChangeWash } from "@/features/capture/change-wash";
import { FlowToast, useFlowToast } from "@/features/numbers/FlowToast";
import { RowDrawer, type DrawerTarget } from "@/features/record/RowDrawer";
import { useUndo } from "@/features/shell/UndoRing";
import type { AppBundle } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { COLORS, PREVIEW_BADGE, THEME, TICK_FILL, TICK_RING } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
// On the app's own page; a preview's Expand opens the row's page over it (round 96, DrawerShell `page`).
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  usePathname: () => "/apps/todo",
}));
// The prototype's clock: Sunday 15 November, 9.41 am.
jest.mock("@/lib/now", () => ({ useNow: () => "2026-11-15T09:41" }));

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
  // 9.31 am in Kuala Lumpur: ten minutes before the clock.
  createdAt: "2026-11-15T01:31:00.000Z",
};
/** From its preview to its page (round 96). */
const edit = async () => fireEvent.press(await screen.findByTestId("row-preview-expand"));
/** Opens the form's View info, where its List and Priority are changed (round 97). */
const info = () => fireEvent.press(screen.getByTestId("row-edit-more"));
/** Picks `value` from the pull-down of the row `testID`. */
const pick = (testID: string, value: string) => {
  fireEvent.press(screen.getByTestId(testID));
  fireEvent.press(screen.getByTestId(`${testID}-menu-${value}`));
};
const sent = () =>
  fetchMock.mock.calls
    .map(([url, init]) => [String(url).replace(/^https?:\/\/[^/]+/, ""), init as RequestInit | undefined] as const)
    .filter(([, init]) => init?.method === "POST" || init?.method === "PATCH")
    .map(([path, init]) => ({ path, method: init!.method, body: JSON.parse(String(init!.body)) as unknown }));

function draw(table: string, target: DrawerTarget, seed?: (client: QueryClient) => void, page?: ReactNode) {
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
  seed?.(client);
  const onClose = jest.fn();
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        {page}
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

test("a new to-do starts in its list: What, Notes, List, Priority (Normal) on both lists, then Due date with No date", () => {
  draw("personal", { kind: "add" });
  expect(screen.getByText("New to-do")).toBeTruthy();
  expect(screen.getByPlaceholderText("Dentist")).toBeTruthy();
  expect(screen.getByLabelText("List, Personal")).toBeTruthy();
  expect(screen.getByLabelText("Priority, Normal")).toBeTruthy();
  expect(screen.queryByText("Type", { includeHiddenElements: true })).toBeNull();
  expect(screen.getByLabelText("Due date, No date")).toBeTruthy();
  expect(screen.queryByText("When", { includeHiddenElements: true })).toBeNull();
  // Every field under its label, in this order (round 45: "notes is supposed to be above when").
  const labels = () =>
    screen
      .getAllByText(/^(What|Notes|List|Type|Priority|Due date)$/, { includeHiddenElements: true })
      .map((t) => t.props.children);
  expect(labels()).toEqual(["What", "Notes", "List", "Priority", "Due date"]);
  pick("row-list", "work");
  expect(screen.getByLabelText("List, Work")).toBeTruthy();
  expect(screen.getByLabelText("Priority, Normal")).toBeTruthy();
  expect(labels()).toEqual(["What", "Notes", "List", "Priority", "Due date"]);
  // A pull-down row holds only its value; its label is over it.
  expect(within(screen.getByTestId("row-list")).queryByText("List")).toBeNull();
  expect(within(screen.getByTestId("row-when")).queryByText("Due date")).toBeNull();
});

test("List is one row: its pull-down ticks the list it's in, and a pick closes it", () => {
  draw("personal", { kind: "add" });
  expect(screen.queryByTestId("row-list-menu")).toBeNull();
  fireEvent.press(screen.getByTestId("row-list"));
  expect(screen.getByTestId("row-list-menu")).toBeTruthy();
  expect(screen.getByTestId("row-list-menu-personal").props.accessibilityState).toMatchObject({ checked: true });
  expect(screen.getByTestId("row-list-menu-work").props.accessibilityState).toMatchObject({ checked: false });
  fireEvent.press(screen.getByTestId("row-list-menu-work"));
  expect(screen.queryByTestId("row-list-menu")).toBeNull();
  // The Priority row's pull-down, the same way: Low, Normal, High.
  fireEvent.press(screen.getByTestId("row-priority"));
  expect(screen.getByTestId("row-priority-menu-normal").props.accessibilityState).toMatchObject({ checked: true });
  fireEvent.press(screen.getByTestId("row-priority-menu-high"));
  expect(screen.getByLabelText("Priority, High")).toBeTruthy();
  // Touching anywhere else closes a pull-down with nothing picked.
  fireEvent.press(screen.getByTestId("row-priority"));
  fireEvent(screen.getByTestId("row-priority-menu-backdrop"), "pressIn");
  expect(screen.queryByTestId("row-priority-menu")).toBeNull();
  expect(screen.getByLabelText("Priority, High")).toBeTruthy();
});

test("Due date opens round 58's plain list: Today, Tomorrow, Another day's month popup, Time once there's a day, No date", async () => {
  const onClose = draw("personal", { kind: "add" });
  fireEvent.press(screen.getByTestId("row-when"));
  expect(screen.getByTestId("row-when-panel")).toBeTruthy();
  // Each with what it means on the right; No date ticked; no Time row until there is a day.
  expect(screen.getByTestId("row-when-today").props.accessibilityLabel).toBe("Today, Sun");
  expect(screen.getByTestId("row-when-tomorrow").props.accessibilityLabel).toBe("Tomorrow, Mon");
  expect(screen.getByTestId("row-when-none").props.accessibilityState).toMatchObject({ selected: true });
  expect(screen.queryByTestId("row-when-time")).toBeNull();
  expect(StyleSheet.flatten(screen.getByTestId("row-when-today").props.style)).toMatchObject({
    minHeight: 48,
    gap: 12,
  });
  // Another day opens the month popup (round 93, ui/DatePopup.tsx); a day picked closes it, ticked with its date.
  fireEvent.press(screen.getByTestId("row-when-day"));
  expect(screen.getByTestId("row-when-calendar-month")).toHaveTextContent("November 2026");
  fireEvent.press(screen.getByTestId("row-when-calendar-later"));
  expect(screen.getByTestId("row-when-calendar-month")).toHaveTextContent("December 2026");
  fireEvent.press(screen.getByTestId("row-when-calendar-earlier"));
  fireEvent.press(screen.getByTestId("row-when-calendar-2026-11-24"));
  expect(screen.queryByTestId("row-when-calendar")).toBeNull();
  expect(screen.getByLabelText("Due date, Tue, 24 Nov")).toBeTruthy();
  expect(screen.getByTestId("row-when-day").props.accessibilityLabel).toBe("Another day, Tue, 24 Nov");
  expect(screen.getByTestId("row-when-day").props.accessibilityState).toMatchObject({ selected: true });
  // Time: Add sets 9:00 am on its wheel.
  fireEvent.press(screen.getByTestId("row-when-time-add"));
  expect(screen.getByLabelText("Due date, Tue, 24 Nov, 9:00 am")).toBeTruthy();
  expect(screen.getByTestId("row-when-time-hour")).toBeTruthy();
  // The badge's row closes the list again.
  fireEvent.press(screen.getByTestId("row-when"));
  expect(screen.queryByTestId("row-when-panel")).toBeNull();
  fireEvent.changeText(screen.getByTestId("row-what"), "Dentist");
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(sent()[0].body).toEqual({
    collectionId: "col-personal",
    data: { what: "Dentist", priority: "normal", date: "2026-11-24", time: "09:00" },
  });
});

test("Due date's Today and Tomorrow pick the day; the time's remove keeps it; No date clears both and closes", () => {
  draw("personal", { kind: "add" });
  fireEvent.press(screen.getByTestId("row-when"));
  fireEvent.press(screen.getByTestId("row-when-today"));
  expect(screen.getByLabelText("Due date, Sun, 15 Nov")).toBeTruthy();
  expect(screen.getByTestId("row-when-today").props.accessibilityState).toMatchObject({ selected: true });
  fireEvent.press(screen.getByTestId("row-when-tomorrow"));
  expect(screen.getByLabelText("Due date, Mon, 16 Nov")).toBeTruthy();
  fireEvent.press(screen.getByTestId("row-when-time-add"));
  expect(screen.getByLabelText("Due date, Mon, 16 Nov, 9:00 am")).toBeTruthy();
  fireEvent.press(screen.getByTestId("row-when-time-remove"));
  expect(screen.getByLabelText("Due date, Mon, 16 Nov")).toBeTruthy();
  fireEvent.press(screen.getByTestId("row-when-none"));
  expect(screen.getByLabelText("Due date, No date")).toBeTruthy();
  expect(screen.queryByTestId("row-when-panel")).toBeNull();
});

test("a stored time no clock can show (06:86, from older builds) reads as none in place, with a time to add", async () => {
  const rows = (row: object) => ({ pages: [{ rows: [row], nextCursor: null }], pageParams: [null] });
  const odd = { ...callMum, id: "p4", data: { what: "Call Mum", date: "2026-11-15", time: "06:86", done: false } };
  draw("personal", { kind: "row", id: "p4" }, (c) => c.setQueryData(qk.collectionRows("col-personal"), rows(odd)));
  await edit();
  expect(screen.getByLabelText("Due date, Sun, 15 Nov")).toBeTruthy();
  expect(screen.queryByText(/6:86/)).toBeNull();
  fireEvent.press(screen.getByTestId("row-when"));
  expect(screen.queryByTestId("row-when-time-value")).toBeNull();
  fireEvent.press(screen.getByTestId("row-when-time-add"));
  expect(screen.getByLabelText("Due date, Sun, 15 Nov, 9:00 am")).toBeTruthy();
});

test("06:86 with no day is no date in place: the panel opens on no day, with no time to change", async () => {
  const rows = (row: object) => ({ pages: [{ rows: [row], nextCursor: null }], pageParams: [null] });
  const odd = { ...callMum, id: "p5", data: { what: "Call Mum", date: null, time: "06:86", done: false } };
  draw("personal", { kind: "row", id: "p5" }, (c) => c.setQueryData(qk.collectionRows("col-personal"), rows(odd)));
  await edit();
  expect(screen.getByLabelText("Due date, No due date")).toBeTruthy();
  fireEvent.press(screen.getByTestId("row-when"));
  expect(screen.queryByTestId("row-when-time-add")).toBeNull();
  expect(screen.queryByTestId("row-when-time-value")).toBeNull();
});

test("Notes is a few lines right after What, never needed, and saved when typed", async () => {
  const onClose = draw("personal", { kind: "add" });
  expect(screen.getByText("Notes")).toBeTruthy();
  expect(screen.getByPlaceholderText("Add details").props.multiline).toBe(true);
  fireEvent.changeText(screen.getByTestId("row-what"), "Email Aisyah the pricing deck");
  fireEvent.changeText(screen.getByTestId("row-notes"), "  Use the November prices, and copy Farid.  ");
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(sent()[0].body).toEqual({
    collectionId: "col-personal",
    data: {
      what: "Email Aisyah the pricing deck",
      priority: "normal",
      date: null,
      time: "",
      notes: "Use the November prices, and copy Farid.",
    },
  });
});

test("a to-do's preview shows its notes as plain words under its title, before the badges; none when it has none", async () => {
  const rows = (row: object) => ({ pages: [{ rows: [row], nextCursor: null }], pageParams: [null] });
  const bug = {
    ...callMum,
    id: "w2",
    data: {
      what: "Fix the login bug on Android",
      priority: "high",
      date: "2026-11-13",
      done: false,
      notes: "Crashes on Android 14 when signing in with Google. Repro on the Pixel 7.",
    },
  };
  draw("work", { kind: "row", id: "w2" }, (c) => c.setQueryData(qk.collectionRows("col-work"), rows(bug)));
  await screen.findByTestId("row-preview");
  expect(screen.getByTestId("preview-Notes")).toHaveTextContent(
    "Crashes on Android 14 when signing in with Google. Repro on the Pixel 7.",
  );
  expect(screen.queryByText("Notes")).toBeNull();
  // Its form opens on it, and an edit that clears it sends it cleared.
  fireEvent.press(screen.getByTestId("row-preview-expand"));
  fireEvent.changeText(screen.getByTestId("row-notes"), "");
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect((sent()[0].body as { data: { notes: string } }).data.notes).toBe("");
  screen.unmount();
  draw("personal", { kind: "row", id: "p1" });
  await screen.findByTestId("row-preview");
  expect(screen.queryByTestId("preview-Notes")).toBeNull();
});

test("an empty What says what to do, and a new one is saved to the list picked", async () => {
  const onClose = draw("personal", { kind: "add" });
  pick("row-list", "work");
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
      body: {
        collectionId: "col-work",
        data: { what: "Book flights to Penang", priority: "normal", date: null, time: "" },
      },
    },
  ]);
  expect(useFlowToast.getState().message).toBe("Saved to Work");
});

test("a to-do opens as its preview: To-do's badge, its tick and title, one badge, and the rest under View info", async () => {
  const onClose = draw("personal", { kind: "row", id: "p1" });
  expect(await screen.findByTestId("row-preview")).toBeTruthy();
  expect(screen.getByTestId("row-preview-app")).toHaveTextContent("To-do");
  expect(screen.getByTestId("row-preview-title")).toHaveTextContent("Call Mum");
  expect(screen.getByLabelText("Mark done").props.accessibilityState).toMatchObject({ checked: false });
  // One badge (round 97): when it's due. Its list and priority are under View info, at the foot's trailing end.
  const badges = within(screen.getByTestId("row-preview-badges"));
  expect(badges.getAllByText(/./).map((t) => t.props.children)).toEqual(["Due today, 8 pm"]);
  expect(screen.queryByTestId("row-preview-extra")).toBeNull();
  expect(screen.queryByLabelText(/^Edit to-do/)).toBeNull();
  expect(within(screen.getByTestId("row-preview-foot")).getByText("View info")).toBeTruthy();
  fireEvent.press(screen.getByText("View info"));
  expect(screen.queryByText(/Saved in/)).toBeNull();
  // One from before priority (none stored) reads Normal here (board tdPriWord).
  expect(screen.getByText("List: Personal")).toBeTruthy();
  expect(screen.getByText("Priority: Normal")).toBeTruthy();
  expect(screen.getByText("Added: 10 min ago")).toBeTruthy();
  expect(screen.getByText(/^Last edited: /)).toBeTruthy();
  expect(screen.getByText("Hide info")).toBeTruthy();
  // Its ✕ closes the sheet.
  fireEvent.press(screen.getByTestId("row-preview-close"));
  expect(onClose).toHaveBeenCalled();
});

test("the preview floats: a card with a 20 pt radius and no grab handle, closed by a swipe down, never a bottom drawer (round 46b)", async () => {
  const onClose = draw("personal", { kind: "row", id: "p1" });
  await screen.findByTestId("row-preview");
  const card = screen.getByTestId("row-sheet");
  expect(StyleSheet.flatten(card.props.style)).toMatchObject({
    borderRadius: 20,
    maxHeight: "100%",
    transformOrigin: "left top",
  });
  expect(StyleSheet.flatten(card.props.style).borderTopLeftRadius).toBeUndefined();
  // 16 in at the sides, 64 clear above and 150 under: its centre 43 above the screen's middle.
  expect(StyleSheet.flatten(screen.getByTestId("row-sheet-frame").props.style)).toMatchObject({
    paddingHorizontal: 16,
    paddingTop: 64,
    paddingBottom: 150,
    justifyContent: "center",
  });
  // Expand and Close on top (round 93), no manual Edit at its foot.
  expect(screen.getByTestId("row-preview-close")).toBeTruthy();
  expect(screen.getByTestId("row-preview-expand")).toBeTruthy();
  expect(screen.queryByTestId("row-preview-edit")).toBeNull();
  await act(async () =>
    fireGestureHandler(getByGestureTestId("row-sheet-swipe"), [
      { state: State.BEGAN, translationY: 0 },
      { state: State.ACTIVE, translationY: 40 },
      { state: State.ACTIVE, translationY: 90 },
      { state: State.END, translationY: 90 },
    ]),
  );
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
});

test("Expand opens its page over the screen: full width and height, no dim, Back and the app's name (round 96)", async () => {
  const onClose = draw("personal", { kind: "row", id: "p1" });
  await screen.findByTestId("row-preview");
  fireEvent.press(screen.getByText("View info"));
  expect(screen.getByRole("button", { name: "Open in To-do" })).toBe(screen.getByTestId("row-preview-expand"));
  await edit();
  // One sheet throughout, now a page: over the whole screen, square, in the page's colour, under the status bar.
  expect(screen.getAllByTestId("row-sheet-page")).toHaveLength(1);
  expect(StyleSheet.flatten(screen.getByTestId("row-sheet-page").props.style)).toMatchObject({
    flex: 1,
    backgroundColor: THEME.light.ink.bg,
    paddingTop: 62,
    paddingBottom: 34,
  });
  expect(StyleSheet.flatten(screen.getByTestId("row-sheet-page").props.style).borderRadius).toBeUndefined();
  // No dimmed screen, no card, no badge: the top bar names the app once, beside Back.
  expect(screen.queryByTestId("row-sheet-scrim", { includeHiddenElements: true })).toBeNull();
  expect(screen.queryByTestId("row-preview")).toBeNull();
  expect(screen.queryByTestId("row-edit-app")).toBeNull();
  expect(screen.getByTestId("row-page-head")).toHaveTextContent("To-do");
  expect(screen.getByDisplayValue("Call Mum")).toBeTruthy();
  // View info stays as it was, open, at the page's foot: the details over the trash's row.
  expect(screen.getByText("List:")).toBeTruthy();
  expect(StyleSheet.flatten(screen.getByTestId("row-edit-extra").props.style)).toMatchObject({ marginTop: "auto" });
  expect(onClose).not.toHaveBeenCalled();
  // Back closes it onto where it was opened (the screen under it, never Data, never the preview).
  fireEvent.press(screen.getByTestId("row-page-head-back"));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(sent()).toEqual([]);
});

test.each([
  ["Cancel", "row-drawer-close"],
  ["Back", "row-page-head-back"],
])("the page's %s closes it with nothing changed", async (_name, testID) => {
  callMum.data = { what: "Call Mum", date: "2026-11-15", time: "20:00", done: false };
  const onClose = draw("personal", { kind: "row", id: "p1" });
  await edit();
  fireEvent.changeText(screen.getByTestId("row-what"), "Call Mum and Dad");
  fireEvent.press(screen.getByTestId(testID));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(sent()).toEqual([]);
});

test("the page's Done saves and closes onto where it was opened, with Changed and Undo; its trash deletes and closes", async () => {
  callMum.data = { what: "Call Mum", date: "2026-11-15", time: "20:00", done: false };
  const onClose = draw("personal", { kind: "row", id: "p1" });
  await edit();
  fireEvent.changeText(screen.getByTestId("row-what"), "Call Mum and Dad");
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(sent()).toEqual([
    {
      path: "/api/records/p1",
      method: "PATCH",
      body: { data: { what: "Call Mum and Dad", priority: "normal", date: "2026-11-15", time: "20:00" } },
    },
  ]);
  // Round 93: a hand edit is undone as a voice change is, "Changed" with Undo, and no Saved toast.
  expect(useUndo.getState().offer?.what).toBe("Changed");
  expect(useFlowToast.getState().message).not.toBe("Saved");
  screen.unmount();
  const closed = draw("personal", { kind: "row", id: "p1" });
  await edit();
  fireEvent.press(screen.getByLabelText("Delete"));
  expect(closed).toHaveBeenCalledTimes(1);
});

test("a row opened with its form (Data) edits in the card; Cancel and Done come back to the preview; only then the scrim closes", async () => {
  const onClose = draw("personal", { kind: "row", id: "p1", edit: true });
  // The form is the floating card, not a drawer or a page (board v93, rounds 47 and 58), and no grab handle.
  expect(await screen.findByTestId("row-sheet-edit")).toBeTruthy();
  expect(screen.getAllByTestId("row-sheet")).toHaveLength(1);
  expect(StyleSheet.flatten(screen.getByTestId("row-sheet").props.style)).toMatchObject({ borderRadius: 20 });
  expect(screen.getByLabelText(/^Edit to-do/)).toBeTruthy();
  expect(screen.queryByTestId("row-preview")).toBeNull();
  // While it's edited the dimmed page doesn't close it.
  fireEvent.press(screen.getByTestId("row-sheet-scrim", { includeHiddenElements: true }));
  expect(onClose).not.toHaveBeenCalled();
  info();
  fireEvent.press(screen.getByLabelText("Cancel"));
  expect(screen.getByTestId("row-preview")).toBeTruthy();
  // View info stays open on the preview.
  expect(screen.getByTestId("row-preview-extra")).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
  // The scrim sits outside the sheet VoiceOver is kept in.
  fireEvent.press(screen.getByTestId("row-sheet-scrim", { includeHiddenElements: true }));
  expect(onClose).toHaveBeenCalled();
});

test("editing keeps the card (round 81): its badge alone on top, where it was, read as what it is now; the foot reads Cancel and Done", async () => {
  draw("personal", { kind: "row", id: "p1" });
  await screen.findByTestId("row-preview");
  // At rest: Expand and Close on top (round 93).
  expect(screen.getByTestId("row-preview-close")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Open in To-do" })).toBe(screen.getByTestId("row-preview-expand"));
  // The top row is Close's 32 under its 16 both ways, so editing moves nothing (round 48).
  expect(StyleSheet.flatten(screen.getByTestId("row-preview-top").props.style)).toMatchObject({
    minHeight: 48,
    paddingTop: 16,
    alignItems: "center",
  });
  screen.unmount();
  draw("personal", { kind: "row", id: "p1", edit: true });
  await screen.findByTestId("row-edit");
  expect(StyleSheet.flatten(screen.getByTestId("row-edit-top").props.style)).toMatchObject({
    minHeight: 48,
    paddingTop: 16,
    alignItems: "center",
  });
  expect(screen.getByTestId("row-edit-app")).toHaveTextContent("To-do");
  expect(screen.getByLabelText("Edit to-do, To-do")).toBeTruthy();
  expect(screen.queryByTestId("row-edit-close")).toBeNull();
  // Cancel leading on the grey, Done trailing in the brand blue (HIG), so the button tapped becomes Done where it was.
  const foot = screen
    .getAllByRole("button")
    .map((b) => b.props.accessibilityLabel as string)
    .filter((name) => name === "Cancel" || name === "Done");
  expect(foot).toEqual(["Cancel", "Done"]);
  expect(screen.getByTestId("row-drawer-close")).toHaveStyle({ backgroundColor: COLORS.surface });
  expect(screen.getByTestId("row-save")).toHaveStyle({ backgroundColor: THEME.light.brand });
  // Round 97: Delete is Close's grey button (32, 10 corners) holding a red trash, leading the row just above the foot,
  // View info trailing.
  const del = screen.getByLabelText("Delete");
  expect(del).toBe(screen.getByTestId("row-delete"));
  expect(StyleSheet.flatten(del.props.style)).toMatchObject({
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
  });
  expect(within(del).queryByText("Delete")).toBeNull();
  const acts = within(screen.getByTestId("row-edit-acts"));
  expect(acts.getByTestId("row-delete")).toBeTruthy();
  expect(acts.getByTestId("row-edit-more")).toBeTruthy();
});

test.each([
  ["under a page that draws its own toast (Notifications, an app's page)", true],
  ["over Home's Shelf, which draws none", false],
])("a Done in the card says no Saved, the undo ring speaks for it (round 93): %s", async (_where, pageToast) => {
  callMum.data = { what: "Call Mum", date: "2026-11-15", time: "20:00", done: false };
  draw("personal", { kind: "row", id: "p1", edit: true }, undefined, pageToast ? <FlowToast /> : null);
  await screen.findByTestId("row-edit");
  fireEvent.changeText(screen.getByTestId("row-what"), "Call Mum and Dad");
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(screen.getByTestId("row-preview")).toBeTruthy());
  expect(screen.queryByText("Saved")).toBeNull();
  expect(useUndo.getState().offer?.what).toBe("Changed");
  // Undo sends what it held back.
  await act(async () => useUndo.getState().offer?.undo());
  expect(sent().at(-1)).toMatchObject({
    path: "/api/records/p1",
    method: "PATCH",
    body: { data: { what: "Call Mum" } },
  });
});

test("editing with the keyboard up: the card rises clear of it, Cancel and Done stay under the scroll, a drag puts it away", async () => {
  const listeners: Record<string, ((e: KeyboardEvent) => void)[]> = {};
  jest.spyOn(Keyboard, "addListener").mockImplementation(((event: string, cb: (e: KeyboardEvent) => void) => {
    (listeners[event] ??= []).push(cb);
    return { remove: jest.fn() };
  }) as unknown as typeof Keyboard.addListener);
  try {
    draw("personal", { kind: "row", id: "p1", edit: true });
    await screen.findByTestId("row-edit");
    const room = () => StyleSheet.flatten(screen.getByTestId("row-sheet-frame").props.style).paddingBottom;
    expect(room()).toBe(150);
    fireEvent(screen.getByTestId("row-notes"), "focus");
    // A 6.3" phone's keyboard with its suggestions: 336 up from the screen's foot.
    const screenY = Dimensions.get("window").height - 336;
    await act(async () => {
      for (const cb of listeners.keyboardWillChangeFrame ?? [])
        cb({ duration: 250, easing: "keyboard", endCoordinates: { screenX: 0, screenY, width: 402, height: 336 } });
    });
    expect(room()).toBe(336 + 16);
    // The foot is outside what scrolls: the card's room ends above the keyboard, and it keeps Done there.
    expect(within(screen.getByTestId("row-edit-scroll")).queryByTestId("row-save")).toBeNull();
    expect(screen.getByTestId("row-save")).toBeOnTheScreen();
    expect(screen.getByTestId("row-edit-scroll")).toHaveProp("keyboardDismissMode", "on-drag");
  } finally {
    jest.restoreAllMocks();
  }
});

test("a to-do's one badge is its due: Overdue keeps its date in red; one undated says No due date, quiet (round 97)", async () => {
  callMum.data = { what: "Call Mum", date: "2026-11-15", time: "20:00", done: false };
  const rows = (row: object) => ({ pages: [{ rows: [row], nextCursor: null }], pageParams: [null] });
  const investor = {
    ...callMum,
    id: "w1",
    data: { what: "Investor call", priority: "high", date: "2026-11-13", time: "20:00", done: false },
  };
  draw("work", { kind: "row", id: "w1" }, (c) => c.setQueryData(qk.collectionRows("col-work"), rows(investor)));
  await screen.findByTestId("row-preview");
  const badges = within(screen.getByTestId("row-preview-badges"));
  expect(badges.getAllByText(/./).map((t) => t.props.children)).toEqual(["Overdue, 13 Nov, 8 pm"]);
  // A late one: its words red, on the same 24 pt round grey pill (board v103), Medium 12/16.
  expect(StyleSheet.flatten(badges.getByText("Overdue, 13 Nov, 8 pm").props.style).color).not.toBe(COLORS.ink2);
  expect(StyleSheet.flatten(badges.getByText("Overdue, 13 Nov, 8 pm").props.style)).toMatchObject({
    fontFamily: "Geist-Medium",
    fontSize: 12,
    lineHeight: 16,
  });
  expect(StyleSheet.flatten(screen.getByTestId("preview-badge-Due").props.style)).toEqual(PREVIEW_BADGE.pill);
  // Its list and its priority are read under View info, High as any other.
  expect(screen.queryByTestId("preview-badge-List")).toBeNull();
  expect(screen.queryByTestId("preview-badge-Priority")).toBeNull();
  fireEvent.press(screen.getByText("View info"));
  expect(screen.getByText("List: Work")).toBeTruthy();
  expect(screen.getByText("Priority: High")).toBeTruthy();
  screen.unmount();
  const someday = { ...callMum, id: "p2", data: { what: "Learn to swim", date: null, done: false } };
  draw("personal", { kind: "row", id: "p2" }, (c) => c.setQueryData(qk.collectionRows("col-personal"), rows(someday)));
  await screen.findByTestId("row-preview");
  // Always one badge: "No due date" in the quiet ink (`.tbadge.empty`), VoiceOver hearing it once.
  expect(screen.getByTestId("preview-badge-Due")).toHaveTextContent("No due date");
  expect(screen.getByTestId("preview-badge-Due").props.accessibilityLabel).toBe("No due date");
  expect(StyleSheet.flatten(screen.getByText("No due date").props.style).color).toBe(THEME.light.ink.ink3);
  screen.unmount();
  const low = { ...callMum, id: "p3", data: { what: "Haircut", priority: "low", date: "2026-11-24", done: false } };
  draw("personal", { kind: "row", id: "p3" }, (c) => c.setQueryData(qk.collectionRows("col-personal"), rows(low)));
  await screen.findByTestId("row-preview");
  expect(screen.getByTestId("preview-badge-Due")).toHaveTextContent("Due 24 Nov");
  fireEvent.press(screen.getByText("View info"));
  expect(screen.getByText("Priority: Low")).toBeTruthy();
});

test("a spoken change of its priority opens View info, so the change shows (round 97, board svApply)", async () => {
  const rows = (row: object) => ({ pages: [{ rows: [row], nextCursor: null }], pageParams: [null] });
  const deck = {
    ...callMum,
    id: "w3",
    data: { what: "Pricing deck", priority: "high", date: "2026-11-16", done: false },
  };
  // Heard as "make the pricing deck urgent": it was Normal before.
  markChange("w3", { priority: "normal" });
  draw("work", { kind: "row", id: "w3" }, (c) => c.setQueryData(qk.collectionRows("col-work"), rows(deck)));
  await screen.findByTestId("row-preview");
  expect(screen.getByTestId("row-preview-extra")).toBeTruthy();
  // Round 94: its words roll from Normal, with no colour, read as the new ones; then they're plain words again.
  expect(screen.getByTestId("preview-Priority").props.accessibilityLabel).toBe("Priority: High");
  expect(
    within(screen.getByTestId("preview-Priority")).getByText("Normal", { includeHiddenElements: true }),
  ).toBeTruthy();
  expect(await screen.findByText("Priority: High")).toBeTruthy();
  expect(screen.getByText("Hide info")).toBeTruthy();
  // Once: closing it again keeps it closed.
  fireEvent.press(screen.getByText("Hide info"));
  expect(screen.queryByTestId("row-preview-extra")).toBeNull();
  screen.unmount();
  // A change of its due only (its badge) leaves View info as it was.
  markChange("w3", { date: "2026-11-15" });
  draw("work", { kind: "row", id: "w3" }, (c) => c.setQueryData(qk.collectionRows("col-work"), rows(deck)));
  await screen.findByTestId("row-preview");
  expect(screen.queryByTestId("row-preview-extra")).toBeNull();
  useChangeWash.getState().set(null);
});

test("VoiceOver hears a badge's label before its words, unless the words already say it", async () => {
  const rows = (row: object) => ({ pages: [{ rows: [row], nextCursor: null }], pageParams: [null] });
  const deck = {
    ...callMum,
    id: "w2",
    data: { what: "Pricing deck", priority: "high", date: "2026-11-15", done: false },
  };
  draw("work", { kind: "row", id: "w2" }, (c) => c.setQueryData(qk.collectionRows("col-work"), rows(deck)));
  await screen.findByTestId("row-preview");
  expect(screen.getByTestId("preview-badge-Due").props.accessibilityLabel).toBe("Due today");
});

test("an app still on revision 6's preview (labelled rows, Saved in) draws it, a late When in red, until it upgrades", async () => {
  const config = bundle.app.config as { data: Record<string, { view?: unknown }> };
  const current = config.data.personal.view;
  // Revision 6's To-do preview, as an app's stored config held it before templates-upgrade.
  config.data.personal.view = {
    title: "what",
    tick: "done",
    rows: [
      { when: { date: "date", time: "time" }, label: "When" },
      { field: "notes", label: "Notes" },
    ],
    more: [
      { meta: "saved_in", label: "Saved in" },
      { meta: "added", label: "Added" },
    ],
  };
  try {
    const rows = (row: object) => ({ pages: [{ rows: [row], nextCursor: null }], pageParams: [null] });
    const late = {
      ...callMum,
      id: "p3",
      data: { what: "Renew road tax", date: "2026-11-13", done: false, notes: "At Pos" },
    };
    draw("personal", { kind: "row", id: "p3" }, (c) => c.setQueryData(qk.collectionRows("col-personal"), rows(late)));
    await screen.findByTestId("row-preview");
    expect(screen.getByTestId("row-preview-title")).toHaveTextContent("Renew road tax");
    expect(screen.queryByTestId("row-preview-badges")).toBeNull();
    expect(screen.getByTestId("preview-When")).toHaveTextContent("Overdue");
    expect(StyleSheet.flatten(screen.getByTestId("preview-When").props.style).color).not.toBe(COLORS.ink2);
    expect(screen.getByTestId("preview-Notes")).toHaveTextContent("At Pos");
    fireEvent.press(screen.getByText("View info"));
    expect(screen.getByText("Saved in: To-do › Personal")).toBeTruthy();
  } finally {
    config.data.personal.view = current;
  }
});

test("the preview's tick ticks it, as every tick does, and shows it done at once", async () => {
  draw("personal", { kind: "row", id: "p1" });
  await screen.findByTestId("row-preview");
  // As its rows' ticks (`poc.html` base `.tick`): a light grey ring, filled in To-do's orange once done.
  const ring = () => StyleSheet.flatten(screen.getByTestId("row-preview-tick-ring").props.style);
  expect(ring()).toMatchObject({ borderColor: TICK_RING });
  expect(ring().backgroundColor).toBeUndefined();
  fireEvent.press(screen.getByLabelText("Mark done"));
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]).toEqual({
    path: "/api/records/p1",
    method: "PATCH",
    body: { data: { done: true }, intent: "tick" },
  });
  expect(screen.getByLabelText("Mark not done").props.accessibilityState).toMatchObject({ checked: true });
  expect(ring()).toMatchObject({ backgroundColor: TICK_FILL, borderColor: TICK_FILL });
  // Round 93: a tick in the preview is undoable, as a list's tick is.
  expect(useUndo.getState().offer?.what).toBe("Done");
});

test("Edit to-do moves it to the list picked, one from before priority as Normal, and offers Changed", async () => {
  callMum.data = { what: "Call Mum", date: "2026-11-15", time: "20:00", done: false };
  const onClose = draw("personal", { kind: "row", id: "p1", edit: true });
  expect(await screen.findByLabelText(/^Edit to-do/)).toBeTruthy();
  expect(screen.getByDisplayValue("Call Mum")).toBeTruthy();
  // The preview's own layout, made editable (board v103): its one badge is its choice.
  expect(screen.getByLabelText("Due date, Sun, 15 Nov, 8:00 pm")).toBeTruthy();
  // Its list and priority are changed under View info (round 97), "List:" and "Priority:" before their badges.
  expect(screen.queryByTestId("row-list")).toBeNull();
  info();
  expect(within(screen.getByTestId("row-info-List")).getByText("List:")).toBeTruthy();
  expect(within(screen.getByTestId("row-info-Priority")).getByText("Priority:")).toBeTruthy();
  // Call Mum has no priority stored: it opens on Normal, as its preview reads it.
  expect(screen.getByLabelText("Priority, Normal")).toBeTruthy();
  expect(screen.getByLabelText("List, Personal")).toBeTruthy();
  pick("row-list", "work");
  fireEvent.press(screen.getByTestId("row-save"));
  // Back on its preview, in the list it's in now.
  await waitFor(() => expect(screen.getByTestId("row-preview")).toBeTruthy());
  expect(sent()).toEqual([
    {
      path: "/api/records/p1",
      method: "PATCH",
      body: {
        data: { what: "Call Mum", priority: "normal", date: "2026-11-15", time: "20:00" },
        collectionId: "col-work",
      },
    },
  ]);
  expect(useUndo.getState().offer?.what).toBe("Changed");
  expect(screen.getByText("List: Work")).toBeTruthy();
  expect(screen.getByText("Priority: Normal")).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
});

test("in place, Due date's No date clears the day and the time, and closes its list", async () => {
  draw("personal", { kind: "row", id: "p1" });
  await edit();
  fireEvent.press(screen.getByTestId("row-when"));
  // It opens on what it holds: today ticked, the time with its remove.
  expect(screen.getByTestId("row-when-today").props.accessibilityState).toMatchObject({ selected: true });
  expect(screen.getByTestId("row-when-time-value")).toHaveTextContent("8:00 pm");
  fireEvent.press(screen.getByTestId("row-when-none"));
  expect(screen.queryByTestId("row-when-panel")).toBeNull();
  // Round 97: the one badge says so as the preview does.
  expect(screen.getByLabelText("Due date, No due date")).toBeTruthy();
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0].body).toEqual({ data: { what: "Call Mum", priority: "normal", date: null, time: "" } });
});

test("in place: the title and the note are typed where they stand, seamless; Done is off while What is empty", async () => {
  callMum.data = {
    what: "Call Mum",
    date: "2026-11-15",
    time: "20:00",
    done: false,
    notes: "About Sunday",
  } as typeof callMum.data;
  const onClose = draw("personal", { kind: "row", id: "p1" });
  await edit();
  const title = screen.getByTestId("row-what");
  // Round 97 ("remove outline and make it seamless"): no wash, box or ring; the words where the preview has them.
  expect(StyleSheet.flatten(title.props.style)).toMatchObject({
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginHorizontal: -6,
    fontFamily: "Geist-SemiBold",
    fontSize: 22,
    lineHeight: 28,
  });
  const note = screen.getByTestId("row-notes");
  for (const field of [title, note, screen.queryByTestId("row-amount")].filter(Boolean)) {
    const style = StyleSheet.flatten(field!.props.style);
    expect(style.backgroundColor).toBeUndefined();
    expect(style.borderRadius).toBeUndefined();
    expect(style.borderWidth).toBeUndefined();
    // The caret and the selection in the brand's ink.
    expect(field!.props.selectionColor).toBe(THEME.light.brandInk);
    expect(field!.props.cursorColor).toBe(THEME.light.brandInk);
  }
  // The note in the preview's own Regular weight.
  expect(StyleSheet.flatten(note.props.style)).toMatchObject({
    fontFamily: "Geist-Regular",
    fontSize: 16,
    lineHeight: 22,
  });
  // No labelled form: no "What" over it.
  expect(screen.queryByText("What", { includeHiddenElements: true })).toBeNull();
  info();
  // The badges keep the preview's size and shape (round 82 D): 24 high, round, 4 by 8 in (6 on the right, after the
  // triangle), Medium 12/16, on the grey.
  expect(StyleSheet.flatten(screen.getByTestId("row-list").props.style)).toMatchObject({
    height: 24,
    borderRadius: 999,
    paddingVertical: 4,
    paddingHorizontal: 8,
    paddingRight: 6,
    backgroundColor: COLORS.surface,
  });
  expect(StyleSheet.flatten(within(screen.getByTestId("row-list")).getByText("Personal").props.style)).toMatchObject(
    PREVIEW_BADGE.words,
  );
  fireEvent.changeText(title, "");
  expect(await screen.findByText("Say what it is.")).toBeTruthy();
  expect(screen.getByTestId("row-save").props.accessibilityState).toMatchObject({ disabled: true });
  fireEvent.changeText(screen.getByTestId("row-what"), "Call Mum");
  expect(screen.getByTestId("row-save").props.accessibilityState).toMatchObject({ disabled: false });
  // Cancel closes its page with nothing changed.
  fireEvent.press(screen.getByLabelText("Cancel"));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(sent()).toEqual([]);
});

test("in place: a to-do that already breaks a rule says why at once, so Done is never off without a reason", async () => {
  const long = "Call Mum about the trip to Penang and the tickets for the ferry";
  expect(long.length).toBeGreaterThan(60);
  callMum.data = { what: long, date: "2026-11-15", time: "20:00", done: false };
  draw("personal", { kind: "row", id: "p1" });
  await edit();
  // Nothing typed yet: the reason shows beside the disabled Done.
  expect(screen.getByTestId("row-hint")).toHaveTextContent("Keep it to 60 characters.");
  expect(screen.getByTestId("row-save").props.accessibilityState).toMatchObject({ disabled: true });
  fireEvent.changeText(screen.getByTestId("row-what"), "Call Mum");
  expect(screen.queryByTestId("row-hint")).toBeNull();
  expect(screen.getByTestId("row-save").props.accessibilityState).toMatchObject({ disabled: false });
});

test("a time with no day is saved on today", async () => {
  callMum.data = { what: "Call Mum", time: "20:00", done: false } as typeof callMum.data;
  draw("personal", { kind: "row", id: "p1" });
  await edit();
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0].body).toEqual({ data: { what: "Call Mum", priority: "normal", date: "2026-11-15", time: "20:00" } });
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
    data: { what: "Investor call", priority: "high", date: "2026-11-12", time: "11:00", done: true },
    createdAt: "2026-11-09T02:12:00.000Z",
  };
  draw("work", { kind: "row", id: "w-done" });
  fetchMock.mockImplementation(
    async () =>
      new Response(JSON.stringify({ collectionId: "col-work", row: investor }), {
        headers: { "content-type": "application/json" },
      }),
  );
  expect(await screen.findByTestId("row-preview")).toBeTruthy();
  expect(screen.getByTestId("row-preview-title")).toHaveTextContent("Investor call");
  expect(screen.getByLabelText("Mark not done")).toBeTruthy();
  // Done, it is never overdue: its day past reads as its date, with its time (round 93's one due wording).
  expect(screen.getByTestId("preview-badge-Due")).toHaveTextContent("Due 12 Nov, 11 am");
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
  const onClose = draw("personal", { kind: "row", id: "p1", edit: true });
  await screen.findByLabelText(/^Edit to-do/);
  const answer = holdPatch();
  info();
  pick("row-list", "work");
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(sent()).toHaveLength(1));
  // The row has left Personal's pages, and the drawer is still the form being saved, looking for nothing.
  expect(screen.getByLabelText(/^Edit to-do/)).toBeTruthy();
  expect(screen.queryByTestId("row-drawer-missing")).toBeNull();
  expect(screen.queryByTestId("row-drawer-loading")).toBeNull();
  await act(async () => answer(200, { ok: true, id: "p1" }));
  // Back on its preview, in Work, as saved, with nothing read to find it there.
  await waitFor(() => expect(screen.getByTestId("row-preview")).toBeTruthy());
  expect(screen.queryByTestId("row-drawer-missing")).toBeNull();
  expect(screen.queryByTestId("row-drawer-loading")).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  expect(got()).toEqual([]);
});

test("a move the server refuses keeps what was typed, and says why", async () => {
  callMum.data = { what: "Call Mum", date: "2026-11-15", time: "20:00", done: false };
  const onClose = draw("personal", { kind: "row", id: "p1", edit: true });
  await screen.findByLabelText(/^Edit to-do/);
  const answer = holdPatch();
  fireEvent.changeText(screen.getByTestId("row-what"), "Call Mum and Dad");
  info();
  pick("row-list", "work");
  fireEvent.press(screen.getByTestId("row-save"));
  await waitFor(() => expect(sent()).toHaveLength(1));
  await act(async () => answer(409, { error: "An entry moves only to another table of its app." }));
  expect(await screen.findByText("An entry moves only to another table of its app.")).toBeTruthy();
  expect(screen.getByDisplayValue("Call Mum and Dad")).toBeTruthy();
  expect(screen.getByLabelText("List, Work")).toBeTruthy();
  expect(screen.queryByTestId("row-drawer-missing")).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
});
