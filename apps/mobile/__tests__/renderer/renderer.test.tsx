import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { useEffect, type ReactNode } from "react";
import { StyleSheet } from "react-native";

import { bentoPlan, type TileSize } from "@storelah/shared/layout/bento";
import { MODULES } from "@storelah/shared/registry/components";
import { APP_THEMES } from "@storelah/shared/theme/palettes";

import type { AppBundle } from "@/lib/api/queries/apps";
import { Bento, bentoColumns } from "@/renderer/Bento";
import { ColorCard } from "@/renderer/ColorCard";
import { fitScale } from "@/renderer/Fit";
import { Ring, Track } from "@/renderer/Meters";
import { CardBoundary } from "@/renderer/Problem";
import { Renderer } from "@/renderer/Renderer";
import { VIEWS, viewFor } from "@/renderer/views";
import { GlanceContext } from "@/renderer/glance";
import { setAppearance } from "@/ui/appearance";
import { Text } from "@/ui/Text";
import { COLORS, THEME, ThemeInkProvider, cardLook } from "@/ui/tokens";

jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const fetchMock = jest.fn();
globalThis.fetch = fetchMock;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const paths = () => fetchMock.mock.calls.map(([url]) => String(url).replace(/^https?:\/\/[^/]+/, ""));

// Skeletons are hidden from assistive tech, so queries have to look past that.
const HIDDEN = { includeHiddenElements: true };
const ISO = "2026-10-01T00:00:00Z";
const field = (key: string, type: string, options: unknown = null) => ({
  id: `f-${key}`,
  key,
  label: key,
  type,
  options,
  required: false,
  description: "",
  position: 0,
});
const comp = (id: string, type: string, config: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  id,
  type,
  version: 1,
  title: `Title ${id}`,
  config: { collection: "sets", ...config },
  position: 0,
  ...over,
});

function bundle(components: ReturnType<typeof comp>[], app: Record<string, unknown> = {}): AppBundle {
  return {
    app: {
      id: "app-1",
      slug: "gym",
      name: "Gym",
      description: "",
      color: null,
      themed: true,
      icon: null,
      iconColor: null,
      createdAt: ISO,
      ...app,
    },
    collections: [
      {
        id: "c1",
        appId: "app-1",
        key: "sets",
        label: "Sets",
        description: "",
        dateFieldKey: "day",
        position: 0,
        createdAt: ISO,
        fields: [
          field("day", "date"),
          field("weight", "number"),
          field("kind", "select", {
            choices: [
              { value: "push", label: "Push" },
              { value: "pull", label: "Pull" },
            ],
          }),
        ],
      },
    ],
    components,
    theme: { name: null, chart: [], tokens: {} },
    views: ["overview", "data", "recordings", "structure"],
    today: "2026-10-16",
  } as unknown as AppBundle;
}

let client: QueryClient;
function show(node: ReactNode) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

beforeEach(() => fetchMock.mockReset());
afterEach(() => client?.clear());

describe("views map", () => {
  it("has exactly one view per registry type, each with a skeleton", () => {
    expect(Object.keys(VIEWS).sort()).toEqual(MODULES.map((m) => m.type).sort());
    for (const m of MODULES) {
      const view = viewFor(m.type)!;
      expect(view.skeleton({ wide: true }).lines).toBeGreaterThan(0);
      expect(typeof view.Render).toBe("function");
    }
    expect(viewFor("nope")).toBeUndefined();
  });
});

describe("bento", () => {
  // The web packs with the same shared bentoPlan; a phone has two columns (one lane).
  const cases: TileSize[][] = [["s", "s", "m", "s", "l", "s"], ["s", "m", "s", "s", "s"], ["l", "m", "m"], ["s"]];

  it.each(cases)("draws the shared plan's rows and spans (%j)", (...sizes) => {
    const tiles = sizes.map((size, i) => ({ id: `t${i}`, size, node: <Text>{`tile ${i}`}</Text> }));
    show(<Bento tiles={tiles} />);
    const plan = bentoPlan(sizes, 2);
    sizes.forEach((_, i) => {
      const style = StyleSheet.flatten(screen.getByTestId(`bento-tile-t${i}`).props.style);
      expect(style.flex).toBe(plan.spans[i]);
    });
    // A pair shares one row; every other item is a row of its own.
    plan.items.forEach((item, i) => {
      const row = within(screen.getByTestId(`bento-row-${i}`));
      for (const t of item.tiles) expect(row.getByTestId(`bento-tile-t${t}`)).toBeTruthy();
    });
  });

  it("matches the web's spans for a known order", () => {
    expect(bentoPlan(["s", "s", "m", "s", "l", "s"], 2).spans).toEqual([1, 1, 2, 2, 2, 2]);
    expect(bentoColumns(390)).toBe(2);
    expect(bentoColumns(1024)).toBe(4);
  });

  it("lays two lanes out on a wide screen", () => {
    const sizes: TileSize[] = ["m", "m", "l", "s", "s", "m"];
    const tiles = sizes.map((size, i) => ({ id: `t${i}`, size, node: <Text>{`tile ${i}`}</Text> }));
    show(<Bento tiles={tiles} columns={4} />);
    for (let i = 0; i < sizes.length; i++) expect(screen.getByText(`tile ${i}`)).toBeTruthy();
  });

  // A tile moved to the other lane used to remount, measure afresh at another height and move back, every frame (the
  // Medication template's card swapped "Today's pills" and "Still to take" without end).
  it("moves a tile between lanes without remounting it, and shows a run once it is measured", () => {
    const mounts: Record<string, number> = {};
    function Counted({ id }: { id: string }) {
      useEffect(() => {
        mounts[id] = (mounts[id] ?? 0) + 1;
      }, [id]);
      return <Text>{id}</Text>;
    }
    const sizes: TileSize[] = ["m", "m", "m"];
    const tiles = sizes.map((size, i) => ({ id: `t${i}`, size, node: <Counted id={`t${i}`} /> }));
    show(<Bento tiles={tiles} columns={4} />);
    const run = () => StyleSheet.flatten(screen.getByTestId("bento-run-0").props.style);
    const left = (k: number) => StyleSheet.flatten(screen.getByTestId(`bento-item-${k}`).props.style).left;
    const measure = (heights: number[]) =>
      heights.forEach((height, i) =>
        fireEvent(screen.getByTestId(`bento-tile-t${i}`), "layout", {
          nativeEvent: { layout: { width: 300, height } },
        }),
      );

    expect(run().opacity).toBe(0);
    measure([300, 50, 50]);
    expect(run().opacity).toBeUndefined();
    const before = [0, 1, 2].map(left);
    measure([50, 300, 50]);
    const after = [0, 1, 2].map(left);
    expect(after).not.toEqual(before);
    measure([50, 300, 50]);
    expect([0, 1, 2].map(left)).toEqual(after);
    expect(mounts).toEqual({ t0: 1, t1: 1, t2: 1 });
  });
});

describe("Renderer", () => {
  const twoCards = bundle([
    comp("a", "summary_card", { aggregate: "count", period: "week" }),
    comp("b", "streak", {}),
    comp("t", "table", { columns: ["day"] }),
  ]);

  it("shows skeletons at once, then each card from one batch query", async () => {
    let answer: (r: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (answer = r)));
    show(<Renderer bundle={twoCards} />);
    expect(screen.getByTestId("skeleton-a", HIDDEN)).toBeTruthy();
    expect(screen.getByTestId("skeleton-b", HIDDEN)).toBeTruthy();
    // Tables live in My data, never on the Overview.
    expect(screen.queryByTestId("skeleton-t", HIDDEN)).toBeNull();
    answer(
      json(200, {
        components: {
          a: { ok: true, data: { value: 1234, previous: null } },
          b: {
            ok: true,
            data: { streak: { current: 3, best: 5, lastDay: "2026-10-16" }, days: [], today: "2026-10-16" },
          },
        },
        today: "2026-10-16",
        filters: [],
      }),
    );
    await screen.findByText("Title a");
    expect(screen.getByText("1.2K")).toBeTruthy();
    expect(screen.getByText("3 days")).toBeTruthy();
    expect(paths()).toEqual(["/api/apps/gym/data"]);
  });

  it("isolates a failing card as its Problem text, and a missing one as could not be loaded", async () => {
    fetchMock.mockResolvedValueOnce(
      json(200, {
        components: { a: { ok: false, error: "Unknown collection nope" } },
        today: "2026-10-16",
        filters: [],
      }),
    );
    show(<Renderer bundle={twoCards} />);
    expect(await screen.findByText("Unknown collection nope")).toBeTruthy();
    expect(screen.getByText("Title b could not be loaded.")).toBeTruthy();
    expect(screen.getByTestId("problem-a").props.accessibilityRole).toBe("alert");
  });

  it("says a version this build cannot draw", async () => {
    fetchMock.mockResolvedValueOnce(
      json(200, {
        components: { a: { ok: true, data: { value: 1, previous: null } } },
        today: "2026-10-16",
        filters: [],
      }),
    );
    show(<Renderer bundle={bundle([comp("a", "summary_card", {}, { version: 99 })])} />);
    expect(await screen.findByText("No renderer for summary_card@99")).toBeTruthy();
  });

  it("asks for the route's page filters and says when the batch fails", async () => {
    fetchMock.mockResolvedValueOnce(json(500, { error: "boom" }));
    show(<Renderer bundle={twoCards} f={["kind:push"]} />);
    expect(await screen.findByTestId("overview-error")).toBeTruthy();
    expect(paths()).toEqual(["/api/apps/gym/data?f=kind%3Apush"]);
  });

  it("has nothing to show without Overview components", () => {
    show(<Renderer bundle={bundle([comp("t", "table", { columns: ["day"] })])} />);
    expect(screen.getByText("Nothing to show in this view.")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("under new filters keeps the chips and skeletons only the filtered collection's cards", async () => {
    const chips = bundle([comp("c", "filter_chips", { field: "kind" }), comp("a", "summary_card", {})]);
    const body = (filters: unknown[]) => ({
      components: {
        c: { ok: true, data: { choices: [{ value: "push", label: "Push" }] } },
        a: { ok: true, data: { value: 7, previous: null } },
      },
      today: "2026-10-16",
      filters,
    });
    fetchMock.mockResolvedValueOnce(json(200, body([])));
    const { rerender } = show(<Renderer bundle={chips} f={[]} />);
    await screen.findByText("7");
    let answer: (r: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (answer = r)));
    rerender(
      <QueryClientProvider client={client}>
        <Renderer bundle={chips} f={["kind:push"]} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("skeleton-a", HIDDEN)).toBeTruthy());
    expect(screen.getByText("Title c")).toBeTruthy();
    const filter = { collectionId: "c1", collection: "sets", field: "kind", kind: "select", values: ["push"] };
    answer(json(200, body([filter])));
    await screen.findByText("7");
  });

  it("hands the chips the route's filters and a way to rewrite them", async () => {
    const onFilters = jest.fn();
    fetchMock.mockResolvedValueOnce(
      json(200, {
        components: {
          c: {
            ok: true,
            data: {
              choices: [
                { value: "push", label: "Push" },
                { value: "pull", label: "Pull" },
              ],
            },
          },
        },
        today: "2026-10-16",
        filters: [],
      }),
    );
    show(
      <Renderer
        bundle={bundle([comp("c", "filter_chips", { field: "kind" })])}
        f={["kind:push"]}
        onFilters={onFilters}
      />,
    );
    const push = await screen.findByTestId("chip-kind-push");
    expect(push.props.accessibilityState.selected).toBe(true);
    fireEvent(screen.getByTestId("chip-kind-pull"), "accessibilityAction", { nativeEvent: { actionName: "activate" } });
    // Both choices picked is the same as All: this field's filters go.
    expect(onFilters).toHaveBeenLastCalledWith([]);
  });

  it("fills a colour card with the palette's strong tone and draws its text in white", async () => {
    fetchMock.mockResolvedValueOnce(
      json(200, {
        components: { a: { ok: true, data: { value: 5, previous: null } } },
        today: "2026-10-16",
        filters: [],
      }),
    );
    show(<Renderer bundle={bundle([comp("a", "summary_card", { card: "color" })], { color: "blue" })} />);
    const title = await screen.findByText("Title a");
    const card = StyleSheet.flatten(screen.getByTestId("card-a").props.style);
    expect(card.backgroundColor).toBe(APP_THEMES.blue.chart[0]);
    expect(StyleSheet.flatten(title.props.style).color).not.toBe(COLORS.ink2);
  });
});

describe("pieces", () => {
  it("Fit shrinks only when the tile is narrower than the design width", () => {
    expect(fitScale(0, 220)).toBe(1);
    expect(fitScale(400, 220)).toBe(1);
    expect(fitScale(177, 220)).toBeCloseTo(0.8045, 3);
  });

  it("a view that throws becomes its own Problem card", () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    function Boom(): ReactNode {
      throw new Error("bad data");
    }
    show(
      <CardBoundary title="Weekly">
        <Boom />
      </CardBoundary>,
    );
    expect(screen.getByText("Weekly could not be drawn.")).toBeTruthy();
    spy.mockRestore();
  });

  it("draws meters on a colour card in the on-colour tokens", () => {
    const { toJSON } = show(
      <ColorCard fill={APP_THEMES.green.accent}>
        <Track ratio={0.4} marker={0.5} tone="bad" />
        <Ring ratio={1.4} />
        <Text>On colour</Text>
      </ColorCard>,
    );
    expect(toJSON()).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByText("On colour").props.style).color).toBe(COLORS.accentInk);
  });
});

describe("ColorCard in each scheme", () => {
  afterEach(() => act(() => setAppearance("system")));

  it.each(["light", "dark"] as const)("draws the plain card and the glance tile on the %s page", (scheme) => {
    act(() => setAppearance(scheme));
    const t = THEME[scheme];
    const card = cardLook(t.ink);
    render(
      <ThemeInkProvider>
        <ColorCard testID="plain" />
        <GlanceContext.Provider value>
          <ColorCard testID="tile" />
        </GlanceContext.Provider>
        <ColorCard fill={APP_THEMES.green.accent} testID="colour" />
      </ThemeInkProvider>,
    );
    const look = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);
    expect(look("plain")).toMatchObject({ backgroundColor: card.fill, borderColor: card.line });
    expect(look("plain").boxShadow).toBe(card.shadow);
    expect(look("tile")).toMatchObject({ backgroundColor: t.ink.surface });
    // A colour card is the template's fill in both schemes.
    expect(look("colour").backgroundColor).toBe(APP_THEMES.green.accent);
  });
});
