// The upgrade sheet from a preview (round 88; features/capture/UpgradeSheet.tsx): never two Modals at once. "Edit by
// voice" at the week's limit steps the preview aside (RowDrawer), the dock's one sheet comes a frame after the preview's
// Modal has gone, and the preview comes back a frame after the sheet's has, by Not now, Upgrade (its toast over the
// preview) or Android back.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AppState, BackHandler, Modal } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { appConfigOf } from "@storelah/shared/templates/spec";
import { TO_DO_SPEC } from "@storelah/shared/templates/todo";

import { DockOverlay, DockProvider, type DockRecorder } from "@/features/capture/Dock";
import type { Usage } from "@/features/capture/quota";
import { UPGRADES_SOON, useUpgradeSheet } from "@/features/capture/UpgradeSheet";
import { FlowToast, useFlowToast } from "@/features/numbers/FlowToast";
import { RowDrawer } from "@/features/record/RowDrawer";
import type { AppBundle } from "@/lib/api/queries/apps";
import { qk } from "@/lib/api/queries/keys";
import { useDockStore } from "@/store/dock";
import { haptic } from "@/ui/haptics";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  usePathname: () => "/",
  useFocusEffect: () => {},
}));
jest.mock("@/lib/now", () => ({ useNow: () => "2026-11-15T09:41" }));
let mockUsage: Usage[] = [];
jest.mock("@/lib/auth/session", () => ({
  useSession: () => ({ state: "ready", me: { user: { id: "user-a" }, usage: mockUsage } }),
}));
jest.mock("@/features/capture/queue", () => ({
  useCaptureQueue: () => ({ submit: jest.fn(async () => {}), dismiss: jest.fn() }),
  useCaptureCards: () => [],
  onCaptureChanged: () => () => {},
}));
jest.mock("@/features/capture/transport", () => ({ warmCapture: jest.fn() }));
jest.mock("@/features/shell/useReduceTransparency", () => ({ useReduceTransparency: () => false }));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;

const bundle = {
  app: { slug: "todo", name: "To-do", config: appConfigOf(TO_DO_SPEC), templateSlug: "todo" },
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
const personal = bundle.collections.find((c) => c.key === "personal")!;
const callMum = {
  id: "p1",
  seq: 1,
  source: "voice",
  data: { what: "Call Mum", date: "2026-11-15", time: "20:00", done: false },
  createdAt: "2026-11-15T01:31:00.000Z",
};

let backHandlers: (() => boolean | null | undefined)[] = [];

beforeEach(() => {
  mockUsage = [
    {
      quota: "ingest",
      label: "Entries",
      used: 200,
      limit: 200,
      resetsAt: new Date(Date.now() + 86_400_000).toISOString(),
    },
  ];
  backHandlers = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_e: string, h: () => boolean) => {
    backHandlers.push(h);
    return { remove: () => (backHandlers = backHandlers.filter((x) => x !== h)) };
  }) as unknown as typeof BackHandler.addEventListener);
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((() => ({ remove: () => {} })) as unknown as typeof AppState.addEventListener);
  fetchMock.mockReset();
});

afterEach(() => {
  jest.restoreAllMocks();
  useDockStore.getState().reset();
  useUpgradeSheet.setState({ open: false, aside: null });
  useFlowToast.getState().clear();
});

const recorder = () => ({ start: jest.fn(async () => {}), finish: jest.fn(async () => {}) }) satisfies DockRecorder;

function draw(rec: DockRecorder) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } },
  });
  client.setQueryData(qk.collectionRows("col-personal"), {
    pages: [{ rows: [callMum], nextCursor: null }],
    pageParams: [null],
  });
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, bottom: 34, left: 0, right: 0 },
      }}
    >
      <QueryClientProvider client={client}>
        <DockProvider recorder={rec}>
          <RowDrawer bundle={bundle} col={personal} target={{ kind: "row", id: "p1" }} canEdit onClose={jest.fn()} />
          <DockOverlay />
          {/* The page's own toast, under the preview: it steps aside while the preview draws its own. */}
          <FlowToast />
        </DockProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

/** "Edit by voice" at the limit: the preview goes at once, the sheet comes a frame later, never both at once. */
async function pressVoice() {
  fireEvent.press(await screen.findByRole("button", { name: "Edit by voice" }));
  expect(screen.queryByTestId("row-preview")).toBeNull();
  expect(screen.queryByTestId("upgrade-sheet")).toBeNull();
  await screen.findByTestId("upgrade-sheet");
  expect(screen.queryByTestId("row-preview")).toBeNull();
  expect(screen.UNSAFE_getAllByType(Modal)).toHaveLength(1);
}

/** The sheet goes at once and the preview comes back a frame later. */
async function backToPreview() {
  expect(screen.queryByTestId("upgrade-sheet")).toBeNull();
  await screen.findByTestId("row-preview");
  expect(screen.UNSAFE_getAllByType(Modal)).toHaveLength(1);
}

describe("the upgrade sheet from a preview's Edit by voice", () => {
  it("steps the preview aside, then Not now brings it back, nothing recorded and no buzz", async () => {
    const rec = recorder();
    const error = jest.spyOn(haptic, "error");
    draw(rec);
    await pressVoice();
    fireEvent.press(screen.getByRole("button", { name: "Not now" }));
    await backToPreview();
    expect(rec.start).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("Upgrade brings the preview back with its toast over it, said once", async () => {
    draw(recorder());
    await pressVoice();
    fireEvent.press(screen.getByTestId("upgrade-sheet-upgrade"));
    await backToPreview();
    await waitFor(() => expect(screen.getAllByText(UPGRADES_SOON)).toHaveLength(1));
  });

  it("Android back closes the sheet and brings the preview back", async () => {
    draw(recorder());
    await pressVoice();
    act(() => screen.UNSAFE_getByType(Modal).props.onRequestClose());
    await backToPreview();
    expect(useUpgradeSheet.getState()).toEqual({ open: false, aside: null });
  });
});
