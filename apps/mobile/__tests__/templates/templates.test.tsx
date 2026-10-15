import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Alert } from "react-native";

import type { TemplateSpec } from "@storelah/shared/templates/spec";

import { Gallery } from "@/features/templates/Gallery";
import { previewCards, type Template } from "@/features/templates/preview";
import { failureText } from "@/features/templates/TemplateActions";
import { TemplateDetail } from "@/features/templates/TemplateDetail";
import { TemplatePreview } from "@/features/templates/TemplatePreview";
import { ApiFailure } from "@/lib/api/client";
import { useSession } from "@/lib/auth/session";

// Storelah's seeded templates (the web's src/lib/templates/defaults.ts, whose imports are type-only): real specs that
// use every Overview component. Required, not imported, so the app's type-check does not follow the web's "@/" paths.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DEFAULT_TEMPLATES } = require("../../../../src/lib/templates/defaults") as {
  DEFAULT_TEMPLATES: { slug: string; name: string; spec: TemplateSpec }[];
};

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));
jest.mock("@/lib/auth/session", () => ({ useSession: jest.fn(() => ({ state: "ready" })) }));
const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockDismissTo = jest.fn();
jest.mock("expo-router", () => {
  const Stack = () => null;
  Stack.Screen = () => null;
  return {
    Stack,
    useRouter: () => ({
      push: mockPush,
      back: mockBack,
      replace: mockReplace,
      dismissTo: mockDismissTo,
      canGoBack: () => true,
    }),
  };
});

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const calls = () =>
  fetchMock.mock.calls.map(
    ([url, init]) =>
      `${(init as RequestInit | undefined)?.method ?? "GET"} ${String(url).replace(/^https?:\/\/[^/]+/, "")}`,
  );

const HIDDEN = { includeHiddenElements: true };
const TODAY = "2026-10-15";
const ISO = "2026-10-01T00:00:00Z";

function template(over: Partial<Template> = {}): Template {
  const seeded = DEFAULT_TEMPLATES[0];
  return {
    slug: seeded.slug,
    name: seeded.name,
    description: "Track it",
    goodFor: "People who track",
    category: "health",
    starter: false,
    color: null,
    icon: null,
    iconColor: null,
    authorName: "Storelah",
    isDefault: true,
    isMine: false,
    status: "published",
    adoptCount: 12,
    collections: seeded.spec.collections.length,
    components: seeded.spec.components.length,
    componentTypes: [],
    createdAt: ISO,
    updatedAt: ISO,
    publishedAt: ISO,
    spec: seeded.spec,
    ...over,
  };
}

let client: QueryClient;
function show(node: ReactNode) {
  // No garbage-collection timers (Infinity schedules none), so a finished mutation does not keep jest alive.
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } },
  });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

beforeEach(() => {
  fetchMock.mockReset();
  mockPush.mockClear();
  mockBack.mockClear();
  mockReplace.mockClear();
  mockDismissTo.mockClear();
  (useSession as jest.Mock).mockReturnValue({ state: "ready" });
});
afterEach(() => client?.clear());

describe("preview from the shared preview-data", () => {
  it.each(DEFAULT_TEMPLATES.map((t) => [t.slug, t.spec] as const))(
    "%s draws every Overview card through its native view, none as a problem",
    (_slug, spec) => {
      const cards = previewCards(spec, TODAY, false);
      expect(cards.length).toBeGreaterThan(0);
      show(<TemplatePreview spec={spec} today={TODAY} />);
      expect(screen.getByTestId("template-preview")).toBeOnTheScreen();
      for (const card of cards) expect(screen.getByTestId(`bento-tile-${card.comp.id}`, HIDDEN)).toBeTruthy();
      expect(screen.queryByRole("alert", HIDDEN)).toBeNull();
    },
  );

  it("memoises a spec's cards by key and day", () => {
    const { spec } = DEFAULT_TEMPLATES[0];
    expect(previewCards(spec, TODAY, true, "k@1")).toBe(previewCards(spec, TODAY, true, "k@1"));
    expect(previewCards(spec, TODAY, true, "k@1")).not.toBe(previewCards(spec, TODAY, false, "k@1"));
    expect(previewCards(spec, "2026-10-16", true, "k@1")).not.toBe(previewCards(spec, TODAY, true, "k@1"));
  });

  it("draws a thumb only once its frame is measured, scaled to it and hidden from assistive tech", () => {
    const { spec } = DEFAULT_TEMPLATES[0];
    show(<TemplatePreview spec={spec} today={TODAY} variant="thumb" />);
    const thumb = screen.getByTestId("template-thumb", HIDDEN);
    expect(thumb.props.accessibilityElementsHidden).toBe(true);
    expect(thumb.props.pointerEvents).toBe("none");
    expect(screen.queryByTestId("bento", HIDDEN)).toBeNull();
    fireEvent(thumb, "layout", { nativeEvent: { layout: { width: 380, height: 237, x: 0, y: 0 } } });
    expect(screen.getByTestId("bento", HIDDEN)).toBeTruthy();
    expect(screen.queryByRole("alert", HIDDEN)).toBeNull();
  });
});

describe("gallery", () => {
  const starter = template({ slug: "todo-list", name: "To-do list", starter: true, category: "habits" });
  const money = template({ slug: "budget", name: "Budget", category: "money", isDefault: false, authorName: "Ada" });
  const mine = template({ slug: "mine", name: "My gym", status: "draft", isMine: true, isDefault: false });

  it("reads the detailed list, draws the cards and opens a template", async () => {
    fetchMock.mockResolvedValue(json(200, { templates: [money, starter], mine: [] }));
    show(<Gallery />);
    expect(screen.getByTestId("templates-loading", HIDDEN)).toBeTruthy();
    await screen.findByText("To-do list");
    expect(calls()).toEqual(["GET /api/templates?detail=1"]);
    expect(screen.getByText("Ada · Adopted 12 times")).toBeOnTheScreen();
    fireEvent.press(screen.getByTestId("chip-money"));
    await waitFor(() => expect(screen.queryByText("To-do list")).toBeNull());
    fireEvent.press(screen.getByTestId("template-card-budget"));
    expect(mockPush).toHaveBeenCalledWith("/templates/budget");
  });

  it("opens on the chip it was asked for, lists the reader's own under Yours, and falls back to All", async () => {
    // A fresh response per read: the gallery is drawn twice.
    fetchMock.mockImplementation(async () => json(200, { templates: [money, starter], mine: [mine] }));
    const first = show(<Gallery initialCategory="yours" />);
    await screen.findByText("My gym");
    expect(screen.queryByText("Budget")).toBeNull();
    fireEvent.press(screen.getByTestId("chip-starters"));
    await screen.findByText("To-do list");
    expect(screen.queryByText("My gym")).toBeNull();
    expect(screen.queryByText("Budget")).toBeNull();
    first.unmount();
    // A chip with nothing in it (no travel template) is not offered: the gallery lists everything.
    show(<Gallery initialCategory="travel" />);
    await screen.findByText("Budget");
    expect(screen.getByText("To-do list")).toBeOnTheScreen();
    expect(screen.queryByTestId("chip-travel")).toBeNull();
  });

  it("says when the gallery could not load and tries again", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));
    show(<Gallery />);
    await screen.findByText("Templates did not load");
    fetchMock.mockResolvedValue(json(200, { templates: [starter], mine: [] }));
    fireEvent.press(screen.getByText("Try Again"));
    await screen.findByText("To-do list");
  });
});

describe("template page and actions", () => {
  const open = (t: Template, warnings: string[] = []) => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const path = String(url).replace(/^https?:\/\/[^/]+/, "");
      if (path === `/api/templates/${t.slug}` && (init?.method ?? "GET") === "GET")
        return json(200, { template: t, warnings });
      if (path.endsWith("/adopt")) return json(200, { slug: "gym-2", name: t.name });
      if (path.endsWith("/publish")) return json(200, { template: { ...t, status: "published", spec: undefined } });
      if (path === `/api/templates/${t.slug}`) return json(200, { ok: true });
      return json(200, { templates: [], mine: [] });
    });
    show(<TemplateDetail slug={t.slug} onMissing={jest.fn()} />);
  };

  it("shows what it stores and shows, and makes an app from it in one tap", async () => {
    const t = template();
    open(t);
    await screen.findByText("Storelah · Adopted 12 times");
    expect(screen.getByText("What you'll store")).toBeOnTheScreen();
    expect(screen.getByText("Shown with sample entries")).toBeOnTheScreen();
    expect(screen.queryByTestId("template-delete")).toBeNull();
    fireEvent.press(screen.getByTestId("template-customise"));
    expect(mockPush).toHaveBeenCalledWith(`/build?template=${t.slug}`);
    fireEvent.press(screen.getByTestId("template-adopt"));
    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledWith("/apps/gym-2"));
    expect(calls()).toContain(`POST /api/templates/${t.slug}/adopt`);
  });

  it("lets the author publish a draft, notes the export's warnings, and discards it after confirming", async () => {
    const t = template({ slug: "mine", status: "draft", isMine: true, isDefault: false, authorName: "Ada" });
    open(t, ["Add a form for Sets"]);
    await screen.findByText("Draft by Ada");
    expect(screen.getByText("Only you can see this draft.")).toBeOnTheScreen();
    expect(screen.getByText("• Add a form for Sets")).toBeOnTheScreen();
    expect(screen.queryByTestId("template-adopt")).toBeNull();
    fireEvent.press(screen.getByTestId("template-publish"));
    await waitFor(() => expect(calls()).toContain("POST /api/templates/mine/publish"));

    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    fireEvent.press(screen.getByTestId("template-delete"));
    const buttons = alert.mock.calls[0][2]!;
    await act(async () => buttons.find((b) => b.style === "destructive")!.onPress!());
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(calls()).toContain("DELETE /api/templates/mine");
    alert.mockRestore();
  });

  it("shows the server's reason when an action fails, and keeps the buttons", async () => {
    const t = template();
    open(t);
    await screen.findByTestId("template-adopt");
    fetchMock.mockResolvedValueOnce(json(400, { error: "You already have 20 apps." }));
    fireEvent.press(screen.getByTestId("template-adopt"));
    await screen.findByText("You already have 20 apps.");
    expect(mockDismissTo).not.toHaveBeenCalled();
    expect(screen.getByTestId("template-adopt")).toBeOnTheScreen();
  });

  it("offers no actions to a read-only session", async () => {
    (useSession as jest.Mock).mockReturnValue({ state: "readOnly" });
    open(template());
    await screen.findByText("Storelah · Adopted 12 times");
    expect(screen.queryByTestId("template-adopt")).toBeNull();
    expect(screen.queryByTestId("template-customise")).toBeNull();
  });

  it("says when the template is gone and offers the gallery", async () => {
    const onMissing = jest.fn();
    fetchMock.mockResolvedValue(json(404, { error: "Not found" }));
    show(<TemplateDetail slug="gone" onMissing={onMissing} />);
    await screen.findByText("This template is not available");
    fireEvent.press(screen.getByText("See Templates"));
    expect(onMissing).toHaveBeenCalled();
  });

  it("words failures as what to do", () => {
    expect(failureText(new TypeError("Network request failed"))).toBe("Check your connection, then try again.");
    expect(failureText(new ApiFailure(503, "retry", "Busy"))).toBe("Check your connection, then try again.");
    expect(failureText(new ApiFailure(400, "error", "Nope"))).toBe("Nope");
  });
});
