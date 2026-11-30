// The cards' state (docs/architecture/template-foundation.md section 2, "Shared state"): one zustand store per app, on
// the phone only, read with selectors, so a change redraws only its readers. It lasts until the process ends, across
// Home, the Overview and Data, and sign-out drops it. A card's own state is keyed by its owner: its component on the
// Overview, and apart on Home, which stays drawn under the app page, so a sheet opens only where it was tapped.
// `shared: true` keys it by name, where cards using it share it.
//
// The store also keeps which cards are drawn, so one card's tap can reach another's page state or scroll to it, and the
// one tip on show.
import { create, type StoreApi, type UseBoundStore } from "zustand";

/** What one card tells the others. */
export type CardRef = {
  id: string;
  pageState?: string;
  /** Whether the batch's response already carries this page. */
  hasPage: (key: number | string) => boolean;
};

export type TipAt = { text: string; x: number; y: number; width: number; height: number };

type TreeState = {
  values: Readonly<Record<string, unknown>>;
  tip: TipAt | null;
  setValue: (key: string, value: unknown) => void;
  setTip: (tip: TipAt | null) => void;
};

export type TreeStore = UseBoundStore<StoreApi<TreeState>> & { cards: Map<string, CardRef> };

const stores = new Map<string, TreeStore>();

/** This app's store, made the first time anything asks. */
export function treeStore(slug: string): TreeStore {
  const found = stores.get(slug);
  if (found) return found;
  const store = create<TreeState>()((set) => ({
    values: {},
    tip: null,
    setValue: (key, value) => set((s) => (s.values[key] === value ? s : { values: { ...s.values, [key]: value } })),
    setTip: (tip) => set((s) => (s.tip === tip ? s : { tip })),
  })) as TreeStore;
  store.cards = new Map();
  stores.set(slug, store);
  return store;
}

/** Sign-out: the next account starts clean. */
export function resetTreeStores() {
  stores.clear();
}

/** A state declaration, as `config.state` holds it. */
export type StateDecl = {
  type: "bool" | "period" | "date" | "text";
  default: boolean | string | null;
  shared?: boolean;
};
type Declares = { state?: Record<string, unknown> };

/** A state's declaration on a card, if it has one. */
export const declOf = (config: Declares, name: string) => config.state?.[name] as StateDecl | undefined;

/** Where a state lives: by name when it's shared, else under its owner (the component, or Home's copy of it). */
export const stateKey = (config: Declares, owner: string, name: string): string =>
  declOf(config, name)?.shared ? `shared:${name}` : `${owner}:${name}`;

/** A stored value, or the declaration's default until something sets it. */
export function stateValue(stored: unknown, config: Declares, name: string): unknown {
  return stored === undefined ? (declOf(config, name)?.default ?? null) : stored;
}

/** A date state reads as none on a page it isn't in, so a pick doesn't reach the pages beside it. */
export function stateOnPage(value: unknown, config: Declares, name: string, page: unknown): unknown {
  if (declOf(config, name)?.type !== "date" || typeof value !== "string" || !page) return value;
  const { from, to } = page as { from?: string; to?: string };
  return from && to && (value < from || value > to) ? null : value;
}

/** Where a calendar keeps the date whose day sheet is open (daySheet.tsx): the phone's alone, under its owner. */
export const sheetKey = (pickKey: string, owner: string): string => `${pickKey}~sheet@${owner}`;
const isSheetKey = (key: string) => key.includes("~sheet@");

/** Whose a card's own state is on Home: apart from the app page's, which stays drawn above it. */
export const homeOwner = (componentId: string): string => `home:${componentId}`;
/** Where a card keeps the rows ticked while a set shows (sets.ts useKept): the phone's alone, apart on Home and on the app page. */
export const keptKey = (owner: string): string => `${owner}:~kept`;

type Card = { id: string; config: unknown };

/** The keys of these cards' states of `types`, as `owner` keeps them; `own` leaves out shared ones. */
function keysOf(
  components: readonly Card[],
  types: readonly StateDecl["type"][],
  owner: (id: string) => string,
  own: boolean,
) {
  return components.flatMap((c) => {
    const config = (c.config ?? {}) as Declares;
    return Object.keys(config.state ?? {})
      .filter((name) => {
        const decl = declOf(config, name);
        return !!decl && types.includes(decl.type) && !(own && decl.shared);
      })
      .map((name) => stateKey(config, owner(c.id), name));
  });
}

/** Where a tap on Home leaves what the app page is to open with (handOff). */
const HANDED = "~handed";

/**
 * Leaves the app page states to open with, by their keys (stateKey): Home's summary opening To-do's page with a set
 * shown (`poc.html` v69 td-set on Home). The page takes them as it opens (resetPeriods), after its own reset.
 */
export function handOff(slug: string, values: Readonly<Record<string, unknown>>) {
  treeStore(slug).getState().setValue(HANDED, values);
}

/**
 * Each of these cards' period states back to its default (the pay month it's in): the app page opens on the current
 * pay month, so a month picked before a payday doesn't outlast it. A set its summary showed closes too (`poc.html`
 * td-open), and the rows it kept go with it, unless Home handed one over to open with (handOff), which opens afresh,
 * with none kept, as a set shown on the page does; so does a day sheet left open, and the calendar's view goes back to
 * its default (Expenses' Heatmap: a text state). The rest of the cards' state stays.
 */
export function resetPeriods(slug: string, components: readonly Card[]) {
  const store = treeStore(slug);
  // A day sheet left open doesn't open again with the page.
  const sheets = Object.keys(store.getState().values).filter(isSheetKey);
  clearKeys(slug, [
    ...keysOf(components, ["period", "text"], (id) => id, false),
    ...components.map((c) => keptKey(c.id)),
    ...sheets,
  ]);
  const handed = store.getState().values[HANDED] as Record<string, unknown> | undefined;
  if (!handed) return;
  store.setState((s) => {
    const values = { ...s.values, ...handed };
    delete values[HANDED];
    return { values };
  });
}

/**
 * Home's own copy of these cards' state (their page, the day picked on it, what's open) back to its defaults, as Home
 * comes back into view: it reopens on this week with today picked and open, as the app page reopens on the pay month
 * it's in. A shared state is the app page's to reset.
 */
export function resetHome(slug: string, components: readonly Card[]) {
  clearKeys(slug, keysOf(components, ["period", "date", "bool", "text"], homeOwner, true));
}

function clearKeys(slug: string, keys: readonly string[]) {
  const store = treeStore(slug);
  if (!keys.some((key) => store.getState().values[key] !== undefined)) return;
  store.setState((s) => {
    const values = { ...s.values };
    for (const key of keys) delete values[key];
    return { values };
  });
}
