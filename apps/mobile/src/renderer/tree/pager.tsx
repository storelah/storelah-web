// `pager`: its children once per page of the card's `pages`, on the one Pager. Each page reads its own figures: the
// batch sends the current page and its neighbours, and the rest come when they're next to the page on show or a tap asks.
// `onSwipe` fires on a person's move only, so a glide set by another card doesn't undo what it set.
//
// A `monthHeader` (or the pay month's `sentence`) at the head of a page stays above the pager and follows the page on
// show, as in the prototype: the month's name and its arrows don't slide (`poc.html` `.msw`, above `.cal-pager`).
//
// On Home it draws its current page only: Home is itself a sideways pager, and a card there keeps to this month. A pager
// whose pages carry their own header with ‹ › (To-do's week) pages on Home too, inside Home's pager, as the prototype's
// week does; never on a template's page, whose phone is a picture of this week. The week steps by its ‹ › alone
// (`swipe: false`, still gliding), so a sideways swipe on it reaches Home's pager and moves to the next app.
import { createContext, useContext, useMemo, useRef } from "react";
import { View } from "react-native";

import type { BindScope } from "@storelah/shared/blocks/bind";
import { pagesBetween, shiftKey, type PageKey, type PagesConfig, type PageWindow } from "@storelah/shared/blocks/pages";
import type { PageBy } from "@storelah/shared/blocks/catalogue";
import type { BlocksPage } from "@storelah/shared/records/component-data";

import { useBlocksPage } from "@/lib/api/queries/data";
import { useGlance } from "@/renderer/glance";
import { Pager, type PagerControls } from "@/ui/Pager";
import { Skeleton } from "@/ui/Skeleton";
import { RADII } from "@/ui/tokens";

import { Kids, Node, ScopeContext, useStateValue, useTree, type BlockProps, type TreeNode } from "./bind";

/** A card's padding: its pages meet its edges, and pad back in. */
const CARD_BLEED = 16;

/**
 * What a block inside a pager can do with it: the month header's arrows and its Today (`home`, back to the page that
 * holds today, which `atHome` says is on show), a date's "bring the foot into view".
 */
export type PagerStep = {
  canBack: boolean;
  canNext: boolean;
  step: (by: number) => void;
  atHome: boolean;
  home: () => void;
  growth: () => number;
};
export const PagerStepContext = createContext<PagerStep | null>(null);
/** Whether the page a block is on is the one on show: the pages beside it are drawn too, ready for a swipe. */
export const PageShownContext = createContext(true);

/** Every key from the window's first to its last. */
export function keysOf(by: PageBy, window: PageWindow): PageKey[] {
  const count = pagesBetween(by, window.first, window.last) + 1;
  return Array.from({ length: Math.max(1, count) }, (_, i) => shiftKey(by, window.first, i));
}

/** Blocks that head a page and stay above the pager, following the page on show: a month's header, the pay month's sentence. */
const HEADS = new Set(["monthHeader", "sentence"]);

/** The header that stays above the pager, and the page's children without it. */
export function liftHeader(kids: unknown): { header: TreeNode | null; kids: unknown } {
  if (!Array.isArray(kids) || kids.length !== 1) return { header: null, kids };
  const only = kids[0] as TreeNode;
  const head = Array.isArray(only.kids) ? (only.kids[0] as TreeNode | undefined) : undefined;
  if (only.b !== "stack" || !head || !HEADS.has(head.b)) return { header: null, kids };
  return { header: head, kids: [{ ...only, kids: (only.kids as unknown[]).slice(1) }] };
}

const onPage = (outer: BindScope, page: BlocksPage): BindScope => ({
  ...outer,
  page: page.page,
  read: { ...(outer.read as object | undefined), ...page.reads },
});

/** One page's scope, or null until it's here. */
function usePageScope(key: PageKey, enabled = true): BindScope | null {
  const { slug, componentId, data } = useTree();
  const outer = useContext(ScopeContext);
  const seeded = data.pages?.[String(key)];
  const { data: fetched } = useBlocksPage(slug, componentId, key, { enabled: enabled && !seeded });
  const page = seeded ?? fetched;
  return useMemo(() => (page ? onPage(outer, page) : null), [outer, page]);
}

/** A page still to come, or one a glide passes on its way: the same height as the page on show. */
const Placeholder = ({ height }: { height: number }) => <Skeleton height={height || 160} radius={RADII.sm} />;

function PageBody({ pageKey, kids, height }: { pageKey: PageKey; kids: unknown; height: number }) {
  const scope = usePageScope(pageKey);
  if (!scope) return <Placeholder height={height} />;
  return (
    <ScopeContext.Provider value={scope}>
      <Kids kids={kids} />
    </ScopeContext.Provider>
  );
}

function Header({ node, pageKey }: { node: TreeNode; pageKey: PageKey }) {
  const scope = usePageScope(pageKey);
  return scope ? (
    <ScopeContext.Provider value={scope}>
      <Node node={node} />
    </ScopeContext.Provider>
  ) : null;
}

function Paged({
  node,
  pages,
  window,
}: BlockProps & { pages: PagesConfig & { state: string; onSwipe?: unknown }; window: PageWindow }) {
  const { run, componentId } = useTree();
  const outer = useContext(ScopeContext);
  const [stored, setKey] = useStateValue(pages.state);
  const keys = useMemo(() => keysOf(pages.by, window), [pages.by, window]);
  const asked = keys.indexOf(stored === "current" || stored == null ? window.current : (stored as PageKey));
  const index = asked >= 0 ? asked : keys.indexOf(window.current);
  const { header, kids } = useMemo(() => liftHeader(node.kids), [node.kids]);
  const controls = useRef<PagerControls | null>(null);

  // A step by the arrows or Today is a person's move, as a swipe is: it does what the card's `onSwipe` says.
  const go = (to: PageKey | undefined) => {
    if (to === undefined || to === keys[index]) return;
    const swiped = Array.isArray(pages.onSwipe) ? pages.onSwipe : [];
    run([{ do: "set", state: pages.state, to }, ...swiped], outer);
  };
  const step: PagerStep = {
    canBack: index > 0,
    canNext: index < keys.length - 1,
    growth: () => controls.current?.growth() ?? 0,
    step: (by) => go(keys[index + by]),
    atHome: keys[index] === window.current,
    home: () => go(window.current),
  };

  return (
    <PagerStepContext.Provider value={step}>
      {header ? <Header node={header} pageKey={keys[index]} /> : null}
      <Pager
        testID={`pager-${componentId}-${node.id}`}
        count={keys.length}
        index={index}
        swipe={node.swipe !== false}
        glide={node.glide === true}
        bleed={CARD_BLEED}
        controls={(c) => {
          controls.current = c;
        }}
        onSwipe={(at) => {
          setKey(keys[at]);
          run(pages.onSwipe, outer);
        }}
        renderPage={(at, { near, height }) =>
          near ? (
            <PageShownContext.Provider value={at === index}>
              <PageBody pageKey={keys[at]} kids={kids} height={height} />
            </PageShownContext.Provider>
          ) : (
            <Placeholder height={height} />
          )
        }
      />
    </PagerStepContext.Provider>
  );
}

export function PagerBlock({ node }: BlockProps) {
  const { config, data, slug } = useTree();
  const home = useGlance();
  // No pages to go through: its children, once.
  if (!config.pages || !data.window)
    return (
      <View>
        <Kids kids={node.kids} />
      </View>
    );
  if (home && (!slug || liftHeader(node.kids).header?.arrows !== true))
    return <PageBody pageKey={data.window.current} kids={node.kids} height={0} />;
  return <Paged node={node} pages={config.pages as never} window={data.window} />;
}
