// The cards' runtime: bindings, what an older build does with a block or an action it doesn't know, the shared state and
// a tap's order.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";

import { ViewBody } from "@/features/app/ViewBody";
import { qk } from "@/lib/api/queries/keys";
import { Renderer, stacksCards, type CardEnv } from "@/renderer/Renderer";
import { SortableBento } from "@/renderer/SortableBento";

import { ACTIONS, BLOCKS } from "@storelah/shared/blocks/catalogue";

import { TREE_BLOCKS } from "@/renderer/tree";
import { runActions, SCROLL_SETTLE_MS, type ActionEnv } from "@/renderer/tree/actions";
import { drawable, statesRead } from "@/renderer/tree/bind";
import { DRAWN_CATALOGUE } from "@/renderer/tree/drawn";
import { stateOnPage, stateValue } from "@/renderer/tree/store";
import { UPDATE_FOR_CARD } from "@/renderer/views/blocks";

import { drawCard, inCard, SLUG } from "../../../test-utils/tree-fixture";

// The views index reaches the API client through the form view; the session cookie is stubbed.
jest.mock("@/lib/auth/client", () => ({ authClient: { getCookie: jest.fn(async () => "storelah.session=abc") } }));

const env = (over: Partial<ActionEnv> = {}): ActionEnv & { log: string[] } => {
  const log: string[] = [];
  const state: Record<string, unknown> = {};
  return {
    log,
    reduceMotion: false,
    get: (n) => state[n],
    set: (n, v) => {
      state[n] = v;
      log.push(`set ${n}=${String(v)}`);
    },
    fetchPage: () => null,
    scrollTo: (c) => log.push(`scroll ${c}`),
    openSheet: (s, pm) => log.push(`sheet ${s} ${String(pm)}`),
    navigate: (to, t) => log.push(`go ${to} ${t}`),
    toggleDone: (r) => log.push(`done ${String(r)}`),
    openRow: (r) => log.push(`open ${String(r)}`),
    wait: async (ms) => {
      log.push(`wait ${ms}`);
    },
    ...over,
  };
};

describe("bind", () => {
  test("a block reads the states it names, in references and text, and not its taps, nested ones too, or children", () => {
    const node = {
      b: "x",
      id: "x",
      if: { all: ["$state.a", { not: "$state.b" }] },
      text: "{state.c|rm} and {now.d}",
      tap: [{ do: "set", state: "e", to: "$state.f" }],
      spentRows: { rows: "$read.bought", tap: [{ do: "openRow", row: "$state.h" }] },
      kids: [{ b: "y", id: "y", open: "$state.g" }],
    };
    expect([...statesRead(node)].sort()).toEqual(["a", "b", "c"]);
  });

  test("a state reads its declared default until set, and a date reads as none off its page", () => {
    const config = { state: { pick: { type: "date", default: null }, on: { type: "bool", default: false } } };
    expect(stateValue(undefined, config, "on")).toBe(false);
    expect(stateValue(true, config, "on")).toBe(true);
    const page = { from: "2026-10-25", to: "2026-11-24" };
    expect(stateOnPage("2026-11-08", config, "pick", page)).toBe("2026-11-08");
    expect(stateOnPage("2026-12-01", config, "pick", page)).toBeNull();
    expect(stateOnPage("2026-12-01", config, "pick", undefined)).toBe("2026-12-01");
  });

  test("text fills its holes and draws its bold runs, when its condition holds", () => {
    drawCard(
      {
        tree: inCard(
          { b: "text", id: "a", text: "Left **{now.left|rm}**" },
          { b: "text", id: "b", text: "Hidden", if: { not: "$now.left" } },
        ),
      },
      { now: { left: 21 }, reads: {} },
    );
    expect(screen.getByText("RM 21")).toBeTruthy();
    expect(screen.queryByText("Hidden")).toBeNull();
  });
});

describe("what a build doesn't know", () => {
  const known = { card: 1, text: 1 };

  // The catalogue a build sends is one it draws, so the server never lists it a template it would have to fall back on.
  test("every block and action up to the catalogue it sends has a view or a handler", async () => {
    // taskRows has only its schema until a template first uses it (template-foundation.md, section 3).
    const blocks = BLOCKS.filter((b) => b.since <= DRAWN_CATALOGUE && b.name !== "taskRows");
    expect(blocks.filter((b) => !TREE_BLOCKS[b.name]).map((b) => b.name)).toEqual([]);
    const sample: Record<string, Record<string, unknown>> = {
      set: { state: "s", to: 1 },
      toggle: { state: "s" },
      scrollTo: { component: "c" },
      openSheet: { sheet: "moveStart" },
      navigate: { to: "data" },
      toggleDone: { row: "r" },
      openRow: { row: "r" },
    };
    for (const { name } of ACTIONS.filter((a) => a.since <= DRAWN_CATALOGUE)) {
      const e = env();
      await runActions([{ do: name, ...sample[name] }], {}, e);
      expect({ name, handled: e.log.length > 0 }).toEqual({ name, handled: true });
    }
  });

  test("a tree of known blocks draws", () => {
    expect(drawable(inCard({ b: "text", id: "t" }), known)).toBe(true);
  });

  test("an unknown block with a fallback draws it, an optional one is left out, any other sends the card to its summary", () => {
    expect(drawable(inCard({ b: "new", id: "n", fallback: { b: "text", id: "t" } }), known)).toBe(true);
    expect(drawable(inCard({ b: "new", id: "n", optional: true }), known)).toBe(true);
    expect(drawable(inCard({ b: "new", id: "n" }), known)).toBe(false);
    expect(drawable(inCard({ b: "new", id: "n", fallback: { b: "newer", id: "m" } }), known)).toBe(false);
  });

  test("the card draws the fallback, hides the optional one, and otherwise its summary", () => {
    drawCard(
      {
        tree: inCard(
          { b: "new", id: "n", fallback: { b: "text", id: "t", text: "Plain words" } },
          { b: "newer", id: "o", optional: true },
        ),
      },
      { now: { left: 21 }, reads: {} },
    );
    expect(screen.getByText("Plain words")).toBeTruthy();
    expect(screen.queryByText(UPDATE_FOR_CARD)).toBeNull();
  });

  test("a card with a block it can't place draws its summary", () => {
    drawCard({ tree: inCard({ b: "new", id: "n" }) }, { now: { left: 21 }, reads: {} });
    expect(screen.getByText(UPDATE_FOR_CARD)).toBeTruthy();
  });

  test("an unknown action does nothing and the rest still run", async () => {
    const e = env();
    await runActions([{ do: "beamUp" }, { do: "set", state: "a", to: 1 }], {}, e);
    expect(e.log).toEqual(["set a=1"]);
  });

  test("a tap that isn't a list does nothing", async () => {
    const e = env();
    await runActions(undefined, {}, e);
    await runActions("set", {}, e);
    expect(e.log).toEqual([]);
  });
});

describe("a tap", () => {
  const spent = [
    { do: "set", state: "dayPick", to: "$item.date" },
    { do: "scrollTo", component: "daily_spending" },
    { do: "set", state: "dayPm", to: "$page.key" },
  ];
  const scope = { item: { date: "2026-11-08" }, page: { key: 7 } };

  test("runs in order, with a fixed wait after scrollTo", async () => {
    const e = env();
    await runActions(spent, scope, e);
    expect(e.log).toEqual([
      "set dayPick=2026-11-08",
      "scroll daily_spending",
      `wait ${SCROLL_SETTLE_MS}`,
      "set dayPm=7",
    ]);
  });

  test("doesn't wait under Reduce Motion", async () => {
    const e = env({ reduceMotion: true });
    await runActions(spent, scope, e);
    expect(e.log).toEqual(["set dayPick=2026-11-08", "scroll daily_spending", "set dayPm=7"]);
  });

  test("doesn't wait after the last action", async () => {
    const e = env();
    await runActions([{ do: "scrollTo", component: "calendar" }], {}, e);
    expect(e.log).toEqual(["scroll calendar"]);
  });

  test("toggle flips, openSheet and navigate pass on what they name, toggleDone and openRow the row", async () => {
    const e = env();
    await runActions(
      [
        { do: "toggle", state: "why" },
        { do: "openSheet", sheet: "moveStart", pm: "$page.key" },
        { do: "navigate", to: "data", table: "expenses" },
        { do: "toggleDone", row: "$item.id" },
        { do: "openRow", row: "$item.id" },
      ],
      { page: { key: 7 }, item: { id: "r1" } },
      e,
    );
    expect(e.log).toEqual(["set why=true", "sheet moveStart 7", "go data expenses", "done r1", "open r1"]);
  });
});

describe("the page", () => {
  const card = {
    id: "k1",
    type: "blocks",
    version: 1,
    title: "Card",
    config: {
      key: "k1",
      collection: "expenses",
      summary: { figure: "$now.left", caption: "left" },
      tree: inCard({ b: "text", id: "t", text: "Hello" }),
    },
  };
  const bundleOf = (config: object) =>
    ({
      app: { id: "a1", slug: SLUG, name: "Expenses", config },
      collections: [{ id: "c1", key: "expenses", label: "Spending", fields: [] }],
      components: [card],
      today: "2026-11-15",
    }) as unknown as CardEnv["bundle"];

  const show = (config: object, canEdit = true, body?: "viewBody") => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } },
    });
    client.setQueryData(qk.appData(SLUG, undefined), {
      components: { k1: { ok: true, data: { reads: {} } } },
      filters: [],
      today: "2026-11-15",
    });
    return render(
      <QueryClientProvider client={client}>
        {body ? (
          <ViewBody view="overview" bundle={bundleOf(config)} canEdit={canEdit} />
        ) : (
          <Renderer bundle={bundleOf(config)} canEdit={canEdit} />
        )}
      </QueryClientProvider>,
    );
  };

  test("blocks cards stack in a column, full width", () => {
    expect(stacksCards([card] as never)).toBe(true);
    show({ layout: { fixed: true } });
    expect(screen.getByText("Hello")).toBeTruthy();
    expect(screen.getByTestId("widget-stack")).toHaveStyle({ gap: 16 });
  });

  test("a template's fixed layout can't be lifted or rearranged, even by a writable session", () => {
    show({ layout: { fixed: true } });
    expect(screen.UNSAFE_queryByType(SortableBento)).toBeNull();
  });

  test("no app's page offers Add Component: asking the AI for a card has ended", () => {
    show({ layout: { fixed: true } }, true, "viewBody");
    expect(screen.queryByText(/Add Component/i)).toBeNull();
    show({}, true, "viewBody");
    expect(screen.queryByText(/Add Component/i)).toBeNull();
    // The cards already made are still drawn, and can still be moved.
    expect(screen.UNSAFE_queryByType(SortableBento)).not.toBeNull();
  });

  test("another app's cards still can", () => {
    show({});
    expect(screen.UNSAFE_queryByType(SortableBento)).not.toBeNull();
  });
});
