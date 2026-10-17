// The apps grid's edit mode (T36; web AppsGrid.tsx): the reducer's rules, then the screen against a mocked API. Holding
// a card starts edit mode with the card's menu open; the × badge, the menu and a drop on the trash ask through an
// alert; a confirmed delete leaves the grid at once (DELETE /api/apps/:slug {name}) and comes back if the server
// refuses; Done, Android back and leaving the tab end edit mode, and the tab bar steps aside meanwhile.
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Alert, BackHandler, RefreshControl, type AlertButton } from "react-native";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import { SafeAreaProvider } from "react-native-safe-area-context";

import AppsScreen from "../../app/(tabs)/apps/all_apps";
import { editReducer, handlesBack, IDLE, onTrash, TRASH_PAD, type EditState } from "@/features/apps/EditMode";
import { trashCaption } from "@/features/apps/EditModeTrash";
import { qk } from "@/lib/api/queries/keys";
import { useAppsEdit } from "@/store/apps-edit";
import { MENU_WIDTH, placeMenu } from "@/ui/Menu";
import { SPACE } from "@/ui/tokens";

const mockPush = jest.fn();
// Every focus effect the screen has asked for (edit mode's, each card's flight target): a test focuses them all and
// blurs them all, as leaving the tab does.
const mockFocusEffects = new Set<() => void | (() => void)>();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    mockFocusEffects.add(effect);
  },
}));
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: jest.fn(() => ({ state: "ready" })) }));
jest.mock("@/lib/api/queries/templates", () => ({ useTemplates: jest.fn(() => ({ data: undefined })) }));

notifyManager.setNotifyFunction((fn) => act(fn));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const ISO = "2026-10-01T00:00:00Z";
const app = (slug: string, name: string) => ({
  id: `id-${slug}`,
  slug,
  name,
  description: "",
  color: null,
  themed: true,
  icon: null,
  iconColor: null,
  createdAt: ISO,
  collections: [],
});
const APPS = [app("spending", "Spending"), app("gym", "Gym"), app("reads", "Reading")];

describe("edit mode reducer", () => {
  const editing = (over: Partial<EditState> = {}): EditState => ({ ...IDLE, editing: true, ...over });

  it("a hold starts edit mode with the card lifted and its menu open", () => {
    expect(editReducer(IDLE, { type: "hold", slug: "gym" })).toEqual({
      ...IDLE,
      editing: true,
      dragging: "gym",
      menu: "gym",
    });
  });

  it("moving the held finger closes the menu; letting go elsewhere puts the card back", () => {
    const held = editReducer(IDLE, { type: "hold", slug: "gym" });
    const moving = editReducer(held, { type: "moved" });
    expect(moving.menu).toBeNull();
    expect(moving.dragging).toBe("gym");
    const dropped = editReducer(editReducer(moving, { type: "overTrash", over: false }), {
      type: "drop",
      onTrash: false,
    });
    expect(dropped).toEqual(editing());
  });

  it("a drop on the trash waits for the alert; cancelled, the card goes home", () => {
    const over = editReducer(editing({ dragging: "gym" }), { type: "overTrash", over: true });
    expect(over.overTrash).toBe(true);
    const waiting = editReducer(over, { type: "drop", onTrash: true });
    expect(waiting).toMatchObject({ confirm: "gym", dragging: "gym", overTrash: true });
    expect(editReducer(waiting, { type: "cancelDelete" })).toEqual(editing());
  });

  it("only picks a card up in edit mode, and not while the alert is up", () => {
    expect(editReducer(IDLE, { type: "pickUp", slug: "gym" })).toBe(IDLE);
    const asking = editing({ confirm: "reads" });
    expect(editReducer(asking, { type: "pickUp", slug: "gym" })).toBe(asking);
    expect(editReducer(editing({ menu: "x" }), { type: "pickUp", slug: "gym" })).toEqual(editing({ dragging: "gym" }));
  });

  it("a delete ends edit mode only when no app is left", () => {
    const asking = editing({ confirm: "gym" });
    expect(editReducer(asking, { type: "deleted", slug: "gym", left: 2 })).toEqual(editing());
    expect(editReducer(asking, { type: "deleted", slug: "gym", left: 0 })).toEqual(IDLE);
  });

  it("Android back closes the menu, then ends edit mode, and leaves the alert alone", () => {
    const menu = editing({ menu: "gym" });
    expect(handlesBack(menu)).toBe(true);
    const closed = editReducer(menu, { type: "back" });
    expect(closed).toEqual(editing());
    expect(editReducer(closed, { type: "back" })).toEqual(IDLE);
    expect(handlesBack(IDLE)).toBe(false);
    const asking = editing({ confirm: "gym" });
    expect(editReducer(asking, { type: "back" })).toBe(asking);
    expect(editReducer(asking, { type: "done" })).toBe(asking);
  });

  it("keeps a delete failure on screen until it is dismissed", () => {
    const failed = editReducer(editing(), { type: "deleteFailed", message: "Gym is back." });
    expect(editReducer(failed, { type: "done" }).failed).toBe("Gym is back.");
    expect(editReducer(failed, { type: "dismissError" }).failed).toBeNull();
  });

  it("counts a drop near the trash as on it", () => {
    const rect = { x: 150, y: 700, width: 64, height: 64 };
    expect(onTrash(rect, 182, 732)).toBe(true);
    expect(onTrash(rect, 150 - TRASH_PAD, 700 - TRASH_PAD)).toBe(true);
    expect(onTrash(rect, 150 - TRASH_PAD - 1, 732)).toBe(false);
    expect(onTrash(null, 182, 732)).toBe(false);
  });

  it("places the menu under the card, over it when the trash bar is too near, inside the screen", () => {
    const frame = { x: 0, y: 0, width: 390, height: 844, bottomInset: 150 };
    const size = { width: MENU_WIDTH, height: 100 };
    const card = { x: 16, y: 200, width: 171, height: 140 };
    // Under the card's middle, kept SPACE.md inside the left edge.
    expect(placeMenu({ anchor: card, frame, size, gap: 8 })).toEqual({ left: SPACE.md, top: 348 });
    // A card low on the screen: the menu would run under the trash bar, so it opens above the card.
    const low = { ...card, x: 203, y: 560 };
    expect(placeMenu({ anchor: low, frame, size, gap: 8 })).toEqual({ left: 390 - MENU_WIDTH - SPACE.md, top: 452 });
    // In a layer that does not start at the window's top, the anchor is moved into the layer's coordinates.
    expect(placeMenu({ anchor: card, frame: { ...frame, y: 100 }, size, gap: 8 }).top).toBe(248);
  });

  it("says what a drop does", () => {
    expect(trashCaption(false, false)).toBe("Drag an app here to delete it");
    expect(trashCaption(true, false)).toBe("Drop here to delete");
    expect(trashCaption(true, true)).toBe("Release to delete");
  });
});

type Native = { measureInWindow: jest.Mock; measureLayout: jest.Mock };
/** The mocked native view behind a test ID: the instance whose measure methods a ref calls. */
type TestNode = { instance?: unknown; parent: TestNode | null };
function nativeView(testID: string): Native {
  let el: TestNode | null = screen.getByTestId(testID, { includeHiddenElements: true }) as unknown as TestNode;
  while (el && typeof (el.instance as Partial<Native> | null)?.measureInWindow !== "function") el = el.parent;
  if (!el) throw new Error(`no native view for ${testID}`);
  return el.instance as Native;
}

describe("edit mode on the Apps screen", () => {
  let client: QueryClient;
  let backHandlers: (() => boolean | null | undefined)[] = [];
  let alerts: { title: string; buttons: AlertButton[] }[] = [];

  const show = () => {
    client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
        mutations: { gcTime: Infinity },
      },
    });
    client.setQueryData(qk.apps, { apps: APPS });
    return render(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={METRICS}>
          <AppsScreen />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
  };
  const names = () => (client.getQueryData(qk.apps) as { apps: { name: string }[] }).apps.map((a) => a.name);
  const gesture = async (slug: string, events: Parameters<typeof fireGestureHandler>[1]) => {
    await act(async () => fireGestureHandler(getByGestureTestId(`app-drag-${slug}`), events));
  };
  const hold = (slug: string) =>
    gesture(slug, [
      { state: State.BEGAN, translationX: 0, translationY: 0, absoluteX: 100, absoluteY: 300 },
      { state: State.ACTIVE, translationX: 0, translationY: 0, absoluteX: 100, absoluteY: 300 },
      { state: State.END, translationX: 0, translationY: 0, absoluteX: 100, absoluteY: 300 },
    ]);
  /** A finger down anywhere outside the open menu (its clear backdrop). */
  const touchOutside = () =>
    fireEvent(screen.getByTestId("app-menu-backdrop", { includeHiddenElements: true }), "pressIn");
  const answer = async (text: string) => {
    const last = alerts.at(-1)!;
    await act(async () => last.buttons.find((b) => b.text === text)!.onPress!());
  };

  beforeEach(() => {
    fetchMock.mockReset();
    mockPush.mockReset();
    alerts = [];
    backHandlers = [];
    useAppsEdit.setState({ editing: false });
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
    client?.clear();
  });

  it("a hold opens edit mode: the menu, the badges, the trash bar, and the tab bar steps aside", async () => {
    show();
    expect(screen.queryByTestId("edit-trash-bar")).toBeNull();
    await hold("gym");
    expect(screen.getByTestId("app-menu-gym")).toBeOnTheScreen();
    // While the menu is open VoiceOver keeps to it: the grid and the trash bar are behind it.
    expect(screen.queryByTestId("edit-trash-bar")).toBeNull();
    expect(screen.getByTestId("edit-trash-bar", { includeHiddenElements: true })).toBeOnTheScreen();
    touchOutside();
    expect(screen.getByTestId("edit-trash-bar")).toBeOnTheScreen();
    for (const name of ["Spending", "Gym", "Reading"])
      expect(screen.getByRole("button", { name: `Delete ${name}` })).toBeOnTheScreen();
    expect(useAppsEdit.getState().editing).toBe(true);

    // In edit mode a tap edits the app's name and icon instead of opening it.
    fireEvent.press(screen.getByRole("button", { name: "Reading" }));
    expect(mockPush).toHaveBeenCalledWith("/apps/reads/identity");

    fireEvent.press(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByTestId("edit-trash-bar")).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete Gym" })).toBeNull();
    expect(useAppsEdit.getState().editing).toBe(false);
  });

  it("a touch outside the menu closes it, and edit mode stays on", async () => {
    show();
    await hold("gym");
    touchOutside();
    expect(screen.queryByTestId("app-menu-gym")).toBeNull();
    expect(screen.getByTestId("edit-trash-bar")).toBeOnTheScreen();
  });

  it("pulling refetches GET /api/apps, with the spinner until it lands, and draws what changed on the web", async () => {
    show();
    let answer!: (res: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
    const pull = () => screen.UNSAFE_getByType(RefreshControl);
    act(() => pull().props.onRefresh());
    expect(pull().props.refreshing).toBe(true);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit | undefined];
    expect(url.replace(/^https?:\/\/[^/]+/, "")).toBe("/api/apps");
    expect(init?.method ?? "GET").toBe("GET");
    await act(async () => answer(json(200, { apps: [...APPS, app("water", "Water")] })));
    await waitFor(() => expect(pull().props.refreshing).toBe(false));
    expect(screen.getByRole("button", { name: "Water" })).toBeOnTheScreen();
  });

  it("a failed pull still lets go of the spinner", async () => {
    show();
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    const pull = () => screen.UNSAFE_getByType(RefreshControl);
    act(() => pull().props.onRefresh());
    await waitFor(() => expect(pull().props.refreshing).toBe(false));
    expect(screen.getByRole("button", { name: "Gym" })).toBeOnTheScreen();
  });

  it("edit mode has no pull to refresh; Done brings it back", async () => {
    show();
    await hold("gym");
    expect(screen.UNSAFE_queryByType(RefreshControl)).toBeNull();
    touchOutside();
    fireEvent.press(screen.getByRole("button", { name: "Done" }));
    expect(screen.UNSAFE_getByType(RefreshControl)).toBeTruthy();
  });

  it("scrolling closes the menu", async () => {
    show();
    await hold("gym");
    fireEvent(screen.getByTestId("apps-scroll", { includeHiddenElements: true }), "scrollBeginDrag");
    expect(screen.queryByTestId("app-menu-gym")).toBeNull();
    expect(screen.getByTestId("edit-trash-bar")).toBeOnTheScreen();
  });

  it("a tap beside the cards ends edit mode", async () => {
    show();
    expect(screen.queryByTestId("apps-edit-backdrop", { includeHiddenElements: true })).toBeNull();
    await hold("gym");
    touchOutside();
    fireEvent.press(screen.getByTestId("apps-edit-backdrop", { includeHiddenElements: true }));
    expect(screen.queryByTestId("edit-trash-bar")).toBeNull();
    expect(useAppsEdit.getState().editing).toBe(false);
  });

  it("the menu edits the name and icon", async () => {
    show();
    await hold("gym");
    fireEvent.press(screen.getByRole("menuitem", { name: "Edit Name & Icon" }));
    expect(mockPush).toHaveBeenCalledWith("/apps/gym/identity");
  });

  it("Android back closes the menu, then ends edit mode", async () => {
    show();
    await hold("gym");
    expect(backHandlers).toHaveLength(1);
    act(() => void backHandlers[0]());
    expect(screen.queryByTestId("app-menu-gym")).toBeNull();
    expect(screen.getByTestId("edit-trash-bar")).toBeOnTheScreen();
    act(() => void backHandlers[0]());
    expect(screen.queryByTestId("edit-trash-bar")).toBeNull();
    expect(backHandlers).toHaveLength(0);
  });

  it("leaving the tab ends edit mode", async () => {
    show();
    await hold("gym");
    const blurs = [...mockFocusEffects].map((focus) => focus());
    act(() => blurs.forEach((blur) => (typeof blur === "function" ? blur() : undefined)));
    expect(screen.queryByTestId("edit-trash-bar")).toBeNull();
  });

  it("deletes from the × badge: gone at once, DELETE with the app's name", async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "DELETE" ? json(200, { ok: true }) : json(200, { apps: APPS.filter((a) => a.slug !== "gym") }),
    );
    show();
    await hold("gym");
    touchOutside();
    fireEvent.press(screen.getByRole("button", { name: "Delete Gym" }));
    expect(alerts.at(-1)!.title).toBe("Delete “Gym”?");
    await answer("Delete App");
    expect(names()).toEqual(["Spending", "Reading"]);
    expect(screen.queryByRole("button", { name: "Gym" })).toBeNull();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/apps\/gym$/);
    expect(init.method).toBe("DELETE");
    expect(JSON.parse(String(init.body))).toEqual({ name: "Gym" });
    // Still in edit mode: two apps are left.
    expect(screen.getByTestId("edit-trash-bar")).toBeOnTheScreen();
  });

  it("a refused delete puts the app back where it was and says why", async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === "DELETE" ? json(400, { error: "Type the app's name to delete it." }) : json(200, { apps: APPS }),
    );
    show();
    await hold("gym");
    fireEvent.press(screen.getByRole("menuitem", { name: "Delete App" }));
    await answer("Delete App");
    await waitFor(() => expect(screen.getByTestId("apps-delete-error")).toBeOnTheScreen());
    expect(names()).toEqual(["Spending", "Gym", "Reading"]);
    expect(screen.getByText(/Gym is back in your apps\. Type the app's name to delete it\./)).toBeOnTheScreen();
    fireEvent.press(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByTestId("apps-delete-error")).toBeNull();
  });

  it("cancelling the alert keeps the app", async () => {
    show();
    await hold("gym");
    touchOutside();
    fireEvent.press(screen.getByRole("button", { name: "Delete Reading" }));
    await answer("Cancel");
    expect(names()).toEqual(["Spending", "Gym", "Reading"]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("edit-trash-bar")).toBeOnTheScreen();
  });

  it("dragging a card onto the trash asks to delete it", async () => {
    show();
    await hold("spending");
    // The trash reports where it is on screen (measureInWindow, a mock per view under jest) once the bar has settled.
    // Under jest the views share one measure mock: reset after the test.
    const measure = nativeView("edit-trash").measureInWindow;
    measure.mockImplementation((cb: (...box: number[]) => void) => cb(163, 700, 64, 64));
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    await gesture("gym", [
      { state: State.BEGAN, translationX: 0, translationY: 0, absoluteX: 280, absoluteY: 300 },
      { state: State.ACTIVE, translationX: 0, translationY: 0, absoluteX: 280, absoluteY: 300 },
      { state: State.ACTIVE, translationX: -90, translationY: 420, absoluteX: 190, absoluteY: 720 },
      { state: State.END, translationX: -90, translationY: 420, absoluteX: 190, absoluteY: 720 },
    ]);
    measure.mockReset();
    expect(alerts.at(-1)?.title).toBe("Delete “Gym”?");
    await answer("Cancel");
    expect(names()).toEqual(["Spending", "Gym", "Reading"]);
  });

  it("each card offers its long-press choices to VoiceOver as actions", async () => {
    show();
    const card = screen.getByRole("button", { name: "Gym" });
    expect(card.props.accessibilityActions.map((a: { label?: string }) => a.label)).toEqual(
      expect.arrayContaining(["Edit Name & Icon", "Delete App"]),
    );
    fireEvent(card, "accessibilityAction", { nativeEvent: { actionName: "delete" } });
    expect(alerts.at(-1)?.title).toBe("Delete “Gym”?");
  });
});
