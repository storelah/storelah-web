// The Overview's renderer (web src/components/renderer/Renderer.tsx): draws each Overview component through its
// type's view (./views) in the bento grid. Its data comes from one batch query, GET /api/apps/[slug]/data?f=, which
// runs every card's load on the server and answers per card, so one failing card is a Problem card and the rest
// still draw. Until a card's data is there it shows its view's skeleton; under new page filters (`f`) only the cards
// on a collection whose filters changed fall back to it (filter chips never do: they update in place).
import { useContext, useMemo, type ReactNode } from "react";
import { StyleSheet, useWindowDimensions } from "react-native";

import type { ResponseOf } from "@storelah/shared/api/contracts";
import { arrangeOverview, tileOf, withChipsFirst } from "@storelah/shared/layout/bento";
import { filtersFor, pageFilterKey, parsePageFilters, type PageFilter } from "@storelah/shared/records/filters";
import {
  collectionOf,
  isComponentType,
  KIND,
  latestVersion,
  OVERVIEW_TYPES,
  typed,
} from "@storelah/shared/registry/components";
import type { WidgetConfig } from "@storelah/shared/registry/types/widget";
import { isLayoutFixed } from "@storelah/shared/templates/spec";
import { activeTheme } from "@storelah/shared/theme/palettes";

import { cardKey, useLentOverview } from "@/features/onboarding/lend";
import { GUIDE_CARD_KEYS, GUIDE_CARD_LIFT } from "@/features/onboarding/script";
import { TourSpot } from "@/features/onboarding/spots";
import { useOverviewData } from "@/lib/api/queries/data";
import type { AppBundle } from "@/lib/api/queries/apps";
import { Banner } from "@/ui/Banner";
import { Text } from "@/ui/Text";
import { SPACE } from "@/ui/tokens";

import { Bento, bentoColumns, Stack } from "./Bento";
import { Fit } from "./Fit";
import { CardBoundary, Problem } from "./Problem";
import { CardSkeleton } from "./Skeleton";
import { SortableBento, type SortableTile } from "./SortableBento";
import { TreeScrollContext } from "./tree/scroll";
import { viewFor, type Collection, type RenderCtx } from "./views";

type Comp = AppBundle["components"][number];
type Overview = ResponseOf<"appData">;

/** A widget that leaves the app page to Home (`page: false`, a to-do's "Today": its board says the same). */
const homeOnly = (c: Comp) => c.type === "widget" && (c.config as Partial<WidgetConfig> | null)?.page === false;

/**
 * The Overview's components, in the person's order: only the types the Overview draws (forms and tables live in My
 * data), less the widgets drawn on Home only.
 */
export function overviewComponents(bundle: AppBundle): Comp[] {
  return bundle.components.filter((c) => (OVERVIEW_TYPES as string[]).includes(c.type) && !homeOnly(c));
}

/**
 * A page of template widgets or `blocks` cards is a column, not a bento: every card full width, 12 pt apart, a bare one
 * (a list drawn straight on the page) as much as a grey card. An app with neither keeps its bento.
 */
export function stacksCards(components: readonly Comp[]): boolean {
  return components.some((c) => c.type === "widget" || c.type === "blocks");
}

/** The gap between a widget page's cards. */
export const STACK_GAP = SPACE.sm + SPACE.xs;
/** The gap between `blocks` cards (`poc.html` `.abody`). */
const BLOCKS_GAP = SPACE.md;

/** The skeleton's lines for a component: its view's, or three for a type or config this build cannot read. */
function skeletonLines(comp: Comp): number {
  try {
    return viewFor(comp.type)?.skeleton(comp.config).lines ?? 3;
  } catch {
    return 3;
  }
}

type Draw =
  | { kind: "skeleton"; lines: number }
  | { kind: "problem"; message: string }
  | { kind: "view"; comp: Comp; col: Collection; data: unknown };

/**
 * What one card shows: its skeleton while its data is on the way (or is stale under changed filters), the server's
 * Problem text, or its view with the data. The client re-checks what it needs to draw (a view, the collection) and
 * says so in the server's words when the bundle and the data disagree.
 */
export function drawFor(
  comp: Comp,
  ctx: {
    overview: Overview | undefined;
    stale: boolean;
    current: PageFilter[];
    byKey: Map<string, Collection>;
  },
): Draw {
  const { overview, stale, current, byKey } = ctx;
  const key = collectionOf(comp.config);
  const col = key ? byKey.get(key) : undefined;
  const result = overview?.components?.[comp.id];
  if (!overview || !result)
    return stale || !overview
      ? { kind: "skeleton", lines: skeletonLines(comp) }
      : { kind: "problem", message: `${comp.title} could not be loaded.` };
  // Data computed for other filters: a card whose collection's filters changed waits for its own (chips excepted).
  if (
    stale &&
    col &&
    comp.type !== "filter_chips" &&
    pageFilterKey(col.id, current) !== pageFilterKey(col.id, overview.filters as PageFilter[])
  ) {
    return { kind: "skeleton", lines: skeletonLines(comp) };
  }
  if (!result.ok) return { kind: "problem", message: result.error };
  if (!viewFor(comp.type) || !isComponentType(comp.type) || comp.version !== latestVersion(comp.type)) {
    return { kind: "problem", message: `No renderer for ${comp.type}@${comp.version}` };
  }
  if (!col) return { kind: "problem", message: `Unknown collection ${key}` };
  return { kind: "view", comp, col, data: result.data };
}

/** Everything one card needs to draw besides its component: the bundle, the batch's data and the page filters. */
export type CardEnv = {
  bundle: AppBundle;
  overview: Overview | undefined;
  /** The data on hand was computed for other filters (placeholder data). */
  stale: boolean;
  current: PageFilter[];
  byKey: Map<string, Collection>;
  f: readonly string[];
  onFilters?: (f: string[]) => void;
  /** The form each table opens (arrangeOverview folded it in), by collection key. */
  formFor?: Map<string, Comp>;
  colors?: string[];
};

/**
 * One Overview card as it draws now: its skeleton, its Problem, or its view with its data (in a CardBoundary, so a
 * view that throws is a Problem card too). The Overview's grid and Home's top sheet both draw cards through it.
 */
export function cardNode(comp: Comp, env: CardEnv): ReactNode {
  const { bundle, overview, stale, current, byKey, f, onFilters, formFor, colors } = env;
  const draw = drawFor(comp, { overview, stale, current, byKey });
  if (draw.kind === "skeleton") return <CardSkeleton lines={draw.lines} testID={`skeleton-${comp.id}`} />;
  if (draw.kind === "problem") return <Problem message={draw.message} testID={`problem-${comp.id}`} />;
  const view = viewFor(comp.type)!;
  const { col } = draw;
  const formRow = comp.type === "table" ? formFor?.get(col.key) : undefined;
  const form = formRow ? typed(formRow) : null;
  const ctx: RenderCtx<unknown> = {
    componentId: comp.id,
    slug: bundle.app.slug,
    title: comp.title,
    config: comp.config,
    col,
    today: overview?.today ?? bundle.today,
    colors,
    field: (k) => (k ? col.fields.find((x) => x.key === k) : undefined),
    filters: filtersFor(col.id, current),
    f,
    setFilters: onFilters,
    addForm: form?.type === "form" ? { title: formRow!.title, config: form.config } : undefined,
  };
  return (
    <CardBoundary title={comp.title}>
      <view.Render data={draw.data} ctx={ctx} />
    </CardBoundary>
  );
}

const NO_FILTERS: readonly string[] = [];

export function Renderer({
  bundle,
  f = NO_FILTERS,
  onFilters,
  canEdit = false,
  onDragging,
}: {
  bundle: AppBundle;
  f?: readonly string[];
  /** Replaces the route's page filters; the filter chips call it. Absent, the chips still draw but take no input. */
  onFilters?: (f: string[]) => void;
  /** A writable session: the tiles can be held to move or delete them (SortableBento). */
  canEdit?: boolean;
  /** A tile is being dragged (the page stops scrolling) or was let go. */
  onDragging?: (dragging: boolean) => void;
}) {
  const { width } = useWindowDimensions();
  const slug = bundle.app.slug;
  // A template's fixed layout can't be rearranged, so its cards don't lift (the routes refuse it too).
  const editable = canEdit && !isLayoutFixed(bundle.app.config);
  const components = useMemo(() => overviewComponents(bundle), [bundle]);
  // No Overview components, no query: there is nothing to ask for.
  const query = useOverviewData(slug, f, { enabled: components.length > 0 });
  // The first open's card steps lend Expenses' Overview the sample account's data, for display only
  // (features/onboarding/lend.ts); the person's own is drawn again the moment they end.
  const lent = useLentOverview(bundle, components, query.data);
  const overview = lent ?? query.data;
  const tree = useContext(TreeScrollContext);
  const byKey = useMemo(() => new Map(bundle.collections.map((c) => [c.key, c])), [bundle.collections]);
  // The filters the route asks for, parsed as the server parses them, to tell which cards placeholder data still fits.
  const current = useMemo(() => parsePageFilters([...f], bundle.collections), [f, bundle.collections]);
  // Charts cannot read tokens: hand views the palette's series colours; the first also fills a colour card.
  const colors = activeTheme(bundle.app)?.chart;

  if (components.length === 0) {
    return (
      <Text tone="ink3" style={styles.empty}>
        Nothing to show in this view.
      </Text>
    );
  }
  // Only a page with nothing to show says the batch failed; a failed refetch keeps the cards it has.
  if (query.error && !overview) {
    return (
      <Banner
        tone="bad"
        testID="overview-error"
        title="These cards did not load"
        message="Check your connection, then try again."
        action={{ label: "Try Again", onPress: () => void query.refetch() }}
      />
    );
  }

  const { shown, formFor } = arrangeOverview(components);
  const stale = !lent && query.isPlaceholderData;

  const cardOf = (comp: Comp) =>
    cardNode(comp, { bundle, overview, stale, current, byKey, f, onFilters, formFor, colors });
  const tile = (comp: Comp, stacked: boolean): SortableTile => {
    const { size, fit } = tileOf(comp);
    const key = cardKey(comp.config);
    // The first open's card steps light these, scrolled 16 under the bar (features/onboarding/spots.tsx).
    const node =
      stacked && key && GUIDE_CARD_KEYS.includes(key) ? (
        <TourSpot name={`card:${key}`} show={() => tree?.toCard(comp.id, -GUIDE_CARD_LIFT)}>
          {cardOf(comp)}
        </TourSpot>
      ) : (
        cardOf(comp)
      );
    return {
      id: comp.id,
      size,
      // A widget page's card is full width as drawn: never fitted to a tile's width.
      node: fit && !stacked ? <Fit width={fit}>{node}</Fit> : node,
      title: comp.title,
      kind: isComponentType(comp.type) ? KIND[comp.type] : comp.type,
    };
  };

  // A saved order as this page draws it: the chips go back above the cards they narrow (arrangeOverview).
  const byId = new Map(shown.map((c) => [c.id, c]));
  const arrange = (ids: readonly string[]) => withChipsFirst(ids.flatMap((id) => byId.get(id) ?? [])).map((c) => c.id);

  // A page of template widgets is a column, every card full width; held, a card opens the same menu as a bento tile
  // (Move Earlier, Move Later, Delete) and can be dragged within the column.
  if (stacksCards(shown)) {
    const tiles = shown.map((c) => tile(c, true));
    const gap = shown.some((c) => c.type === "blocks") ? BLOCKS_GAP : STACK_GAP;
    return editable ? (
      <SortableBento slug={slug} tiles={tiles} stack={{ gap }} arrange={arrange} onDragging={onDragging} />
    ) : (
      <Stack tiles={tiles} gap={gap} />
    );
  }

  const tiles = shown.map((c) => tile(c, false));
  return editable ? (
    <SortableBento slug={slug} tiles={tiles} columns={bentoColumns(width)} arrange={arrange} onDragging={onDragging} />
  ) : (
    <Bento tiles={tiles} columns={bentoColumns(width)} />
  );
}

const styles = StyleSheet.create({
  empty: { textAlign: "center", paddingVertical: SPACE.xl + SPACE.sm },
});
