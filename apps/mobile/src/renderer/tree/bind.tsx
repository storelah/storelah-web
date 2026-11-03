// A card's tree on the phone: what a block reads, through the shared bindings (@storelah/shared/blocks/bind), and how a
// node finds its view. A block asks for its scope with useBound, which subscribes it to the states it reads and no
// others.
import { createContext, useCallback, useContext, useMemo, type ComponentType } from "react";
import { useShallow } from "zustand/react/shallow";

import { holesOf, parseRef, type BindScope } from "@storelah/shared/blocks/bind";
import type { BlocksData } from "@storelah/shared/records/component-data";
import type { BlocksConfig } from "@storelah/shared/registry/types/blocks";

import type { Collection } from "../views/view";
import { stateKey, stateOnPage, stateValue, treeStore } from "./store";

export type TreeNode = { b: string; id: string; kids?: unknown[]; fallback?: unknown; optional?: boolean } & Record<
  string,
  unknown
>;
export type BlockProps = { node: TreeNode };
export type BlockView = ComponentType<BlockProps>;

export type Tree = {
  slug: string;
  componentId: string;
  config: BlocksConfig;
  data: BlocksData;
  col: Collection;
  blocks: Readonly<Record<string, BlockView>>;
  /** Runs a tap's actions with this scope. */
  run: (tap: unknown, scope: BindScope) => void;
  /** Brings this card's foot into view, allowing for `grow` pt it's about to gain. */
  showFoot: (grow: number) => void;
};

export const TreeContext = createContext<Tree | null>(null);
/** What a block reads besides state: `now` and `read`, then `page` under a pager and `item` in a list. */
export const ScopeContext = createContext<BindScope>({});

export function useTree(): Tree {
  const tree = useContext(TreeContext);
  if (!tree) throw new Error("A block needs its card's tree.");
  return tree;
}

const NOT_READ = new Set(["kids", "fallback", "info", "tap", "spentTap"]);

/** The states a node's own attributes read, in references and in text. Its children and its taps don't count. */
export function statesRead(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (typeof value === "string") {
    const ref = parseRef(value);
    if (ref?.scope === "state" && ref.path[0]) out.add(ref.path[0]);
    for (const hole of holesOf(value)) {
      const [scope, name] = hole.path.split(".");
      if (scope === "state" && name) out.add(name);
    }
  } else if (Array.isArray(value)) {
    for (const v of value) statesRead(v, out);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) if (!NOT_READ.has(k)) statesRead(v, out);
  }
  return out;
}

/** The scope a block binds with: what's around it, plus the states it reads. */
export function useBound(node: TreeNode): BindScope {
  const { slug, config, componentId } = useTree();
  const outer = useContext(ScopeContext);
  const names = useMemo(() => [...statesRead(node)], [node]);
  const stored = treeStore(slug)(useShallow((s) => names.map((n) => s.values[stateKey(config, componentId, n)])));
  return useMemo(() => {
    const state: Record<string, unknown> = {};
    names.forEach((n, i) => {
      state[n] = stateOnPage(stateValue(stored[i], config, n), config, n, outer.page);
    });
    return { ...outer, state };
  }, [names, stored, config, outer]);
}

/** One named state and its setter. No name reads as null and sets nothing. */
export function useStateValue(name: string | undefined): [unknown, (value: unknown) => void] {
  const { slug, config, componentId } = useTree();
  const store = treeStore(slug);
  const key = name ? stateKey(config, componentId, name) : "";
  const stored = store((s) => (key ? s.values[key] : undefined));
  const set = useCallback(
    (value: unknown) => {
      if (key) store.getState().setValue(key, value);
    },
    [store, key],
  );
  return [name ? stateValue(stored, config, name) : null, set];
}

/** Whether every node of a tree can be drawn here: known, or with a `fallback` that can be, or `optional`. */
export function drawable(node: unknown, known: Readonly<Record<string, unknown>>): boolean {
  const n = node as TreeNode | null;
  if (!n || typeof n.b !== "string") return false;
  if (!known[n.b]) return n.fallback ? drawable(n.fallback, known) : n.optional === true;
  return Array.isArray(n.kids) ? n.kids.every((kid) => drawable(kid, known)) : true;
}

/** A node: its view, else its `fallback`, else nothing (an `optional` one; `drawable` caught the rest). */
export function Node({ node }: BlockProps) {
  const { blocks } = useTree();
  const View = blocks[node.b];
  if (View) return <View node={node} />;
  return node.fallback ? <Node node={node.fallback as TreeNode} /> : null;
}

/** A container's children. */
export function Kids({ kids }: { kids: unknown }) {
  if (!Array.isArray(kids)) return null;
  return (kids as TreeNode[]).map((kid) => <Node key={kid.id} node={kid} />);
}
