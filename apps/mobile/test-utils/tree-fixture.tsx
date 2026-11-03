// A card's tree drawn the way the app page draws it: through the blocks view, with a fresh app store.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react-native";

import { TreeScrollContext, type TreeScroll } from "@/renderer/tree/scroll";
import { resetTreeStores, treeStore } from "@/renderer/tree/store";
import { VIEWS, type Collection, type RenderCtx } from "@/renderer/views";

export const SLUG = "finance";

const col = {
  id: "c1",
  key: "expenses",
  label: "Spending",
  fields: [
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

export type Draw = { config: Record<string, unknown>; data: unknown; id?: string; slug?: string };

export function Card({ config, data, id = "k1", slug = SLUG }: Draw) {
  const ctx = {
    componentId: id,
    slug,
    title: "Card",
    config: { key: id, collection: "expenses", summary: { figure: "$now.left", caption: "left" }, ...config },
    col,
    today: "2026-11-15",
    field: () => undefined,
    filters: [],
    f: [],
  } as unknown as RenderCtx<never>;
  return <Blocks data={data} ctx={ctx} />;
}

export function drawCards(cards: Draw[], scroll?: Partial<TreeScroll>) {
  resetTreeStores();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value: TreeScroll = { toCard: jest.fn(), showFoot: jest.fn(), ...scroll };
  const view = render(
    <QueryClientProvider client={client}>
      <TreeScrollContext.Provider value={value}>
        {cards.map((c) => (
          <Card key={c.id ?? "k1"} {...c} />
        ))}
      </TreeScrollContext.Provider>
    </QueryClientProvider>,
  );
  return { ...view, client, scroll: value };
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
