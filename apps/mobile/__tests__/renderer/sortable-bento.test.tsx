// The Overview's reorder and delete (T36; web SortableBento.tsx, ComponentMenu.tsx), against a mocked API. Holding a
// tile opens its menu (title, kind, Move Earlier/Later, Delete); dragging it onto another tile moves it there; every
// new order is saved with PUT /api/apps/:slug/components/order {ids} (checked against the shared contract), shown at
// once and put back if the save fails; Delete asks first, then DELETE /api/components/:id.
import { Value } from "@sinclair/typebox/value";
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert, BackHandler, type AlertButton } from "react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ComponentOrderRequest } from "@storelah/shared/api/contracts";

import type { AppBundle } from "@/lib/api/queries/apps";
import { placeInOrder } from "@/lib/api/queries/components";
import { qk } from "@/lib/api/queries/keys";
import {
  moveTo,
  placed,
  SortableBento,
  stepped,
  tileActions,
  tileAt,
  type Arrange,
  type SortableTile,
} from "@/renderer/SortableBento";
import { MENU_WIDTH, placeMenu } from "@/ui/Menu";
import { PortalScope } from "@/ui/Portal";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

// Reanimated's mock makes a new shared value on every render; the real one keeps it for the component's life, and the
// drag relies on that (the tiles' boxes, measured once, are read by every frame of the gesture).
jest.mock("react-native-reanimated", () => {
  const mock = require("react-native-reanimated/mock");
  const { useRef } = require("react");
  const useSharedValue = (init: unknown) => {
    const ref = useRef(null);
    if (ref.current === null) ref.current = mock.useSharedValue(init);
    return ref.current;
  };
  const extra = { useReducedMotion: () => false, useSharedValue };
  return { ...mock, ...extra, default: { ...mock.default, ...extra } };
});

notifyManager.setNotifyFunction((fn) => act(fn));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";
const FORM = "00000000-0000-4000-8000-0000000000ff";

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const comp = (id: string, type: string, title: string) => ({ id, type, version: 1, title, config: {}, position: 0 });
const BUNDLE = {
  app: { id: "app-1", slug: "gym", name: "Gym" },
  collections: [],
  components: [
    comp(A, "streak", "Streak"),
    comp(FORM, "form", "Add set"),
    comp(B, "chart", "Volume"),
    comp(C, "goal", "Goal"),
  ],
  theme: { name: null, chart: [], tokens: {} },
  views: [],
  today: "2026-10-16",
} as unknown as AppBundle;

const tiles = (): SortableTile[] =>
  [
    { id: A, title: "Streak", kind: "Streak" },
    { id: B, title: "Volume", kind: "Chart" },
    { id: C, title: "Goal", kind: "Goal" },
  ].map((t) => ({ ...t, size: t.id === C ? "l" : "s", node: <Text>{`${t.title} card`}</Text> }));

/** The tiles' boxes in the grid: Streak and Volume side by side, Goal across under them. */
const BOXES: Record<string, [number, number, number, number]> = {
  [A]: [0, 0, 170, 120],
  [B]: [186, 0, 170, 120],
  [C]: [0, 136, 356, 160],
};

type Native = { measureLayout: jest.Mock };
type TestNode = { instance?: unknown; parent: TestNode | null };
function nativeView(testID: string): Native {
  let el: TestNode | null = screen.getByTestId(testID) as unknown as TestNode;
  while (el && typeof (el.instance as Partial<Native> | null)?.measureLayout !== "function") el = el.parent;
  if (!el) throw new Error(`no native view for ${testID}`);
  return el.instance as Native;
}

let client: QueryClient;
/** The shared measure mock a test gave an implementation, reset after it. */
let measured: jest.Mock | null = null;
let alerts: { title: string; buttons: AlertButton[] }[] = [];
let backHandlers: (() => boolean | null | undefined)[] = [];

/** A page that keeps A first, as Renderer keeps filter chips above the first card they narrow. */
const A_FIRST: Arrange = (ids) => [A, ...ids.filter((id) => id !== A)];

function show(arrange?: Arrange, stack?: { gap: number }) {
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
      mutations: { gcTime: Infinity },
    },
  });
  client.setQueryData(qk.app("gym"), BUNDLE);
  const onDragging = jest.fn();
  render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={METRICS}>
        <PortalScope>
          <SortableBento slug="gym" tiles={tiles()} arrange={arrange} onDragging={onDragging} stack={stack} />
        </PortalScope>
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
  // Under jest the views share one set of measure mocks; each tile answers with its own box, by its test ID.
  measured = nativeView(`sortable-${A}`).measureLayout;
  measured.mockImplementation(function (
    this: { props: { testID?: string } },
    _host: unknown,
    ok: (...box: number[]) => void,
  ) {
    const box = BOXES[(this.props.testID ?? "").replace("sortable-", "")];
    if (box) ok(...box);
  });
  return onDragging;
}

const order = () => (client.getQueryData(qk.app("gym")) as AppBundle).components.map((c) => c.id);
const pan = (id: string, events: Parameters<typeof fireGestureHandler>[1]) =>
  act(async () => fireGestureHandler(getByGestureTestId(`tile-drag-${id}`), events));
const hold = (id: string) =>
  pan(id, [
    { state: State.BEGAN, x: 40, y: 40, absoluteX: 56, absoluteY: 240, translationX: 0, translationY: 0 },
    { state: State.ACTIVE, x: 40, y: 40, absoluteX: 56, absoluteY: 240, translationX: 0, translationY: 0 },
    { state: State.END, x: 40, y: 40, absoluteX: 56, absoluteY: 240, translationX: 0, translationY: 0 },
  ]);
/** VoiceOver's or TalkBack's action on a tile. */
const act11y = (id: string, actionName: string) =>
  act(async () =>
    fireEvent(screen.getByTestId(`tile-actions-${id}`), "accessibilityAction", { nativeEvent: { actionName } }),
  );
const sent = () =>
  fetchMock.mock.calls.map(([url, init]: [string, RequestInit]) => ({
    path: String(url).replace(/^https?:\/\/[^/]+/, ""),
    method: init?.method ?? "GET",
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  }));

beforeEach(() => {
  fetchMock.mockReset();
  alerts = [];
  backHandlers = [];
  jest.spyOn(Alert, "alert").mockImplementation((title, _message, buttons) => {
    alerts.push({ title, buttons: buttons ?? [] });
  });
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_e: string, h: () => boolean) => {
    backHandlers.push(h);
    return { remove: () => (backHandlers = backHandlers.filter((x) => x !== h)) };
  }) as unknown as typeof BackHandler.addEventListener);
});
afterEach(() => {
  jest.restoreAllMocks();
  measured?.mockReset();
  measured = null;
  client?.clear();
});

describe("ordering helpers", () => {
  it("moves an id to an index the way the web's arrayMove does", () => {
    expect(moveTo([A, B, C], A, 2)).toEqual([B, C, A]);
    expect(moveTo([A, B, C], C, 0)).toEqual([C, A, B]);
    expect(moveTo([A, B, C], B, 1)).toEqual([A, B, C]);
    expect(moveTo([A, B, C], B, 5)).toEqual([A, B, C]);
  });

  it("finds the tile under a point, never the dragged one", () => {
    const rects = Object.entries(BOXES).map(([id, [x, y, width, height]]) => ({ id, x, y, width, height }));
    expect(tileAt(rects, 200, 60, A)).toBe(B);
    expect(tileAt(rects, 60, 200, A)).toBe(C);
    expect(tileAt(rects, 60, 60, A)).toBeNull();
    expect(tileAt(rects, 178, 60, A)).toBeNull(); // the gap between tiles
  });

  it("reorders the bundle in the places the moved components held, leaving the others put", () => {
    const next = placeInOrder(BUNDLE.components, [C, A, B]).map((c) => c.id);
    expect(next).toEqual([C, FORM, A, B]);
  });

  it("opens the menu under the finger, over it near the screen's bottom, inside the screen", () => {
    const frame = { x: 0, y: 0, width: 390, height: 844, bottomInset: 100 };
    const size = { width: MENU_WIDTH, height: 190 };
    const finger = (x: number, y: number) => ({ x, y, width: 0, height: 0 });
    expect(placeMenu({ anchor: finger(10, 50), frame, size, gap: SPACE.md })).toEqual({ left: SPACE.md, top: 66 });
    expect(placeMenu({ anchor: finger(380, 50), frame, size, gap: SPACE.md }).left).toBe(390 - MENU_WIDTH - SPACE.md);
    // A hold on the last tile, near the tab bar: the menu opens over the finger instead of off the screen.
    expect(placeMenu({ anchor: finger(200, 700), frame, size, gap: SPACE.md }).top).toBe(700 - SPACE.md - 190);
    // Under the status bar it never goes.
    expect(placeMenu({ anchor: finger(200, 0), frame, size, gap: SPACE.md, top: 59 }).top).toBe(59 + SPACE.md);
    // A pull-down button's menu (Up next's Remind me) opens under the button from its left edge.
    const button = { x: 120, y: 400, width: 150, height: 48 };
    expect(placeMenu({ anchor: button, frame, size, gap: SPACE.sm, align: "start" })).toEqual({ left: 120, top: 456 });
  });

  it("offers VoiceOver only the moves a tile can make", () => {
    const names = (earlier: boolean, later: boolean) => tileActions(earlier, later).map((a) => a.name);
    expect(names(false, true)).toEqual(["moveLater", "delete"]);
    expect(names(true, true)).toEqual(["moveEarlier", "moveLater", "delete"]);
    expect(names(true, false)).toEqual(["moveEarlier", "delete"]);
  });

  it("refuses a move the page would draw back where it was", () => {
    expect(placed([A, B, C], B, 2)).toEqual([A, C, B]);
    // The chips-first rule puts A back in front: dropping B on A moves nothing.
    expect(placed([A, B, C], B, 0, A_FIRST)).toBeNull();
    expect(placed([A, B, C], A, 2, A_FIRST)).toBeNull();
    expect(placed([A, B, C], C, 1, A_FIRST)).toEqual([A, C, B]);
    // A step goes to the nearest place that really moves the tile.
    expect(stepped([A, B, C], B, -1, A_FIRST)).toBeNull();
    expect(stepped([A, B, C], B, 1, A_FIRST)).toEqual([A, C, B]);
    expect(stepped([A, B, C], A, 1, A_FIRST)).toBeNull();
    const chipsAfterB: Arrange = (ids) => {
      const rest = ids.filter((id) => id !== A);
      rest.splice(rest.indexOf(C), 0, A);
      return rest;
    };
    // [B, A, C] with A held above C: C one earlier is still drawn after A, two earlier moves it.
    expect(stepped([B, A, C], C, -1, chipsAfterB)).toEqual([A, C, B]);
  });
});

describe("SortableBento", () => {
  it("stacks a widget page's cards full width, 12 pt apart, and a hold opens the same menu that saves its moves", async () => {
    fetchMock.mockResolvedValue(json(200, { ok: true }));
    show(undefined, { gap: 12 });
    // A column, not a bento: every card its own full-width row.
    expect(screen.queryByTestId("bento")).toBeNull();
    expect(screen.getByTestId("widget-stack")).toHaveStyle({ gap: 12 });
    for (const id of [A, B, C]) expect(screen.getByTestId(`stack-item-${id}`)).toBeOnTheScreen();
    await hold(A);
    expect(screen.getByTestId(`component-menu-${A}`)).toBeOnTheScreen();
    expect(screen.getByRole("menuitem", { name: "Move Earlier" })).toBeDisabled();
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeOnTheScreen();
    fireEvent.press(screen.getByRole("menuitem", { name: "Move Later" }));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toEqual({ path: "/api/apps/gym/components/order", method: "PUT", body: { ids: [B, A, C] } });
  });

  it("a hold opens the tile's menu; Move Later saves the new order", async () => {
    fetchMock.mockResolvedValue(json(200, { ok: true }));
    const onDragging = show();
    await hold(A);
    expect(screen.getByTestId(`component-menu-${A}`)).toBeOnTheScreen();
    // Its title and its kind (both "Streak" here).
    expect(screen.getAllByText("Streak", { exact: true })).toHaveLength(2);
    expect(screen.getByRole("menuitem", { name: "Move Earlier" })).toBeDisabled();
    expect(onDragging).toHaveBeenCalledWith(true);
    expect(onDragging).toHaveBeenLastCalledWith(false);

    fireEvent.press(screen.getByRole("menuitem", { name: "Move Later" }));
    expect(screen.queryByTestId(`component-menu-${A}`)).toBeNull();
    await waitFor(() => expect(sent()).toHaveLength(1));
    const [put] = sent();
    expect(put).toEqual({ path: "/api/apps/gym/components/order", method: "PUT", body: { ids: [B, A, C] } });
    expect(Value.Check(ComponentOrderRequest, put.body)).toBe(true);
    expect(order()).toEqual([B, FORM, A, C]);
  });

  it("dragging a tile onto another moves it there", async () => {
    fetchMock.mockResolvedValue(json(200, { ok: true }));
    show();
    // A first hold measures the tiles; the backdrop closes its menu.
    await hold(A);
    // The backdrop is for fingers (VoiceOver closes the menu with its escape gesture).
    fireEvent(screen.getByTestId("component-menu-backdrop", { includeHiddenElements: true }), "pressIn");
    // jest-utils completes a sequence it is given, so the drag is sent whole: picked up, over Goal, let go there.
    await pan(A, [
      { state: State.BEGAN, x: 40, y: 40, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, x: 40, y: 40, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, x: 60, y: 200, translationX: 20, translationY: 160 },
      { state: State.END, x: 60, y: 200, translationX: 20, translationY: 160 },
    ]);
    // Moving on from the hold closed the menu it opened.
    expect(screen.queryByTestId(`component-menu-${A}`)).toBeNull();
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0].body).toEqual({ ids: [B, C, A] });
  });

  it("a tile dropped where the page would not draw it springs home and saves nothing", async () => {
    show(A_FIRST);
    await hold(B);
    fireEvent(screen.getByTestId("component-menu-backdrop", { includeHiddenElements: true }), "pressIn");
    expect(
      screen.getByTestId(`tile-actions-${B}`).props.accessibilityActions.map((a: { name: string }) => a.name),
    ).toEqual(["moveLater", "delete"]);
    // Over A (kept first): no ring, and let go there it goes back.
    await pan(B, [
      { state: State.BEGAN, x: 40, y: 40, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, x: 40, y: 40, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, x: -146, y: 40, translationX: -186, translationY: 0 },
      { state: State.END, x: -146, y: 40, translationX: -186, translationY: 0 },
    ]);
    expect(screen.queryByTestId(`drop-target-${A}`)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("puts the old order back when the save fails, and says so", async () => {
    fetchMock.mockResolvedValue(json(500, { error: "boom" }));
    show();
    await hold(C);
    fireEvent.press(screen.getByRole("menuitem", { name: "Move Earlier" }));
    await waitFor(() => expect(screen.getByTestId("bento-error")).toBeOnTheScreen());
    expect(screen.getByText("The new order could not be saved.")).toBeOnTheScreen();
    expect(order()).toEqual([A, FORM, B, C]);
  });

  it("Delete asks first, then removes the component", async () => {
    fetchMock.mockResolvedValue(json(200, { ok: true }));
    show();
    await hold(B);
    fireEvent.press(screen.getByRole("menuitem", { name: "Delete" }));
    await waitFor(() => expect(alerts).toHaveLength(1));
    expect(alerts[0].title).toBe("Delete “Volume”?");
    await act(async () => alerts[0].buttons.find((b) => b.text === "Delete")!.onPress!());
    await waitFor(() => expect(order()).toEqual([A, FORM, C]));
    expect(sent()[0]).toMatchObject({ path: `/api/components/${B}`, method: "DELETE" });
  });

  it("VoiceOver and TalkBack move and delete a tile through its actions", async () => {
    fetchMock.mockResolvedValue(json(200, { ok: true }));
    show();
    const tile = screen.getByTestId(`tile-actions-${B}`);
    expect(tile.props.accessibilityLabel).toBe("Volume, Chart");
    expect(tile.props.accessibilityActions.map((a: { label: string }) => a.label)).toEqual([
      "Move Earlier",
      "Move Later",
      "Delete",
    ]);
    await act11y(B, "moveEarlier");
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0].body).toEqual({ ids: [B, A, C] });
    expect(order()).toEqual([B, FORM, A, C]);

    await act11y(C, "delete");
    await waitFor(() => expect(alerts).toHaveLength(1));
    expect(alerts[0].title).toBe("Delete “Goal”?");
    await act(async () => alerts[0].buttons.find((b) => b.text === "Delete")!.onPress!());
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toMatchObject({ path: `/api/components/${C}`, method: "DELETE" });
  });

  it("Android back closes the menu", async () => {
    show();
    await hold(A);
    expect(backHandlers).toHaveLength(1);
    act(() => void backHandlers[0]());
    expect(screen.queryByTestId(`component-menu-${A}`)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
