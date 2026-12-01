// A card's tree drawn the way the app page draws it: through the blocks view, with a fresh app store.
import { GlanceContext, GlanceOpenContext } from "@/renderer/glance";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { TreeScrollContext, type TreeScroll } from "@/renderer/tree/scroll";
import { resetTreeStores, treeStore } from "@/renderer/tree/store";
import { VIEWS, type Collection, type RenderCtx } from "@/renderer/views";

export const SLUG = "finance";

const col = {
  id: "c1",
  key: "expenses",
  label: "Spending",
  fields: [
    { key: "item", label: "What", type: "text", options: {} },
    { key: "amount", label: "Amount", type: "currency", options: {} },
    {
      key: "category",
      label: "Category",
      type: "select",
      options: {
        choices: [
          { value: "food", label: "Food" },
          { value: "transport", label: "Transport" },
          { value: "other", label: "Other" },
        ],
      },
    },
  ],
} as unknown as Collection;

const Blocks = VIEWS.blocks.Render as unknown as (p: { data: unknown; ctx: unknown }) => React.ReactElement;

/** A card's tree, its data, and the table it is about (Expenses' Spending unless given). */
export type Draw = { config: Record<string, unknown>; data: unknown; id?: string; slug?: string; table?: Collection };

export function Card({ config, data, id = "k1", slug = SLUG, table = col }: Draw) {
  const ctx = {
    componentId: id,
    slug,
    title: "Card",
    config: { key: id, collection: "expenses", summary: { figure: "$now.left", caption: "left" }, ...config },
    col: table,
    today: "2026-11-15",
    field: () => undefined,
    filters: [],
    f: [],
  } as unknown as RenderCtx<never>;
  return <Blocks data={data} ctx={ctx} />;
}

export function drawCards(cards: Draw[], scroll?: Partial<TreeScroll>, onHome = false, openApp?: () => void) {
  resetTreeStores();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const value: TreeScroll = {
    toCard: jest.fn(),
    showFoot: jest.fn(),
    toEnd: jest.fn(),
    showBelow: jest.fn(),
    ...scroll,
  };
  // A sheet opens over the page, clear of its insets.
  const metrics = {
    frame: { x: 0, y: 0, width: 402, height: 874 },
    insets: { top: 62, bottom: 34, left: 0, right: 0 },
  };
  const tree = (drawn: Draw[]) => (
    <SafeAreaProvider initialMetrics={metrics}>
      <QueryClientProvider client={client}>
        <TreeScrollContext.Provider value={value}>
          <GlanceContext.Provider value={onHome}>
            <GlanceOpenContext.Provider value={openApp ?? null}>
              {drawn.map((c) => (
                <Card key={c.id ?? "k1"} {...c} />
              ))}
            </GlanceOpenContext.Provider>
          </GlanceContext.Provider>
        </TreeScrollContext.Provider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
  const view = render(tree(cards));
  /** The same cards with new data, as a read coming back draws them: what they hold stays. */
  const redraw = (drawn: Draw[]) => view.rerender(tree(drawn));
  return { ...view, client, scroll: value, redraw };
}

export const drawCard = (
  config: Record<string, unknown>,
  data: unknown = { reads: {} },
  scroll?: Partial<TreeScroll>,
) => drawCards([{ config, data }], scroll);

/** What a state holds now. */
export const stateOf = (key: string) => treeStore(SLUG).getState().values[key];

/** A tree with its children in a card. */
export const inCard = (...kids: unknown[]) => ({ b: "card", id: "card", kids });

/** A pay month's days from `from`, each spending `spent` (by date), up to `today`. */
export function monthDays(
  from: string,
  length: number,
  today: string,
  spent: Record<string, number> = {},
  items: Record<string, unknown[]> = {},
) {
  const start = Date.parse(`${from}T00:00:00Z`);
  return Array.from({ length }, (_, i) => {
    const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    return {
      date,
      spent: spent[date] ?? 0,
      when: date < today ? "past" : date === today ? "today" : "later",
      limit: date <= today ? 33 : null,
      items: items[date] ?? [],
    };
  });
}

/** Aina's day, as `money.today` sends it: the board's 15 Nov, RM 796.50 before today and RM 9.50 today. */
export const NOW = {
  key: 7,
  daysLeft: 10,
  firstMonth: false,
  keepPct: 20,
  keepAmount: 254,
  afterCommitments: 1270,
  free: 1016,
  perDay: 33,
  limit: 21.95,
  left: 12.45,
  over: false,
  overBy: 0,
  leftShare: 12.45 / 21.95,
  spentBefore: 796.5,
  spentToday: 9.5,
  hasSpentToday: true,
  pastIt: false,
  cutDown: true,
  onTrack: false,
  overPlan: 108,
};

const pageOf = (key: number, from: string, to: string, name: string, days: unknown[], extra: object = {}) => ({
  page: {
    key,
    from,
    to,
    name,
    title: name,
    year: 2026,
    length: days.length,
    free: 1016,
    perDay: 33,
    forecast: null,
    spentPerDay: 26,
    days,
    moneyIn: 3300,
    moneyInShown: 3300,
    commitments: 2030,
    spent: 806,
    kept: 464,
    keptShown: 464,
    keepPct: 20,
    keepAmount: 254,
    ended: [],
    movedFrom: null,
    movedNote: null,
    ...extra,
  },
  reads: {},
});

/** Three pay months, October's, November's (under way) and December's, the way the batch sends them. */
export const TODAY_DATA = {
  now: NOW,
  reads: {},
  window: { first: 6, current: 7, last: 8 },
  pages: {
    "6": pageOf(
      6,
      "2026-09-25",
      "2026-10-24",
      "October",
      monthDays("2026-09-25", 30, "2026-11-15", { "2026-09-30": 40 }),
    ),
    "7": pageOf(
      7,
      "2026-10-25",
      "2026-11-24",
      "November",
      monthDays("2026-10-25", 31, "2026-11-15", { "2026-11-08": 38 }),
      { title: "This November", forecast: 21.95 },
    ),
    "8": pageOf(8, "2026-11-25", "2026-12-24", "December", monthDays("2026-11-25", 30, "2026-11-15"), {
      forecast: 33,
      spent: 0,
      kept: 1270,
      keptShown: 1270,
    }),
  },
};
