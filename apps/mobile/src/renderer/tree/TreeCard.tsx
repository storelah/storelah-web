// A whole `blocks` card: its tree, with what its blocks need around them. A tap runs here, because it can reach other
// cards: their page state, their place on the page.
import { useQueryClient } from "@tanstack/react-query";
import { router, type Href } from "expo-router";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "react-native-reanimated";

import { routes } from "@storelah/shared/api/routes";
import type { BindScope } from "@storelah/shared/blocks/bind";
import type { BlocksData } from "@storelah/shared/records/component-data";
import { doneAtNow } from "@storelah/shared/records/mark-done";
import type { BlocksConfig } from "@storelah/shared/registry/types/blocks";

import { StartSheet } from "@/features/numbers/StartSheet";
import { apiFetch } from "@/lib/api/client";
import { blocksPageQuery } from "@/lib/api/queries/data";
import { qk } from "@/lib/api/queries/keys";

import type { RenderCtx } from "../views/view";
import { runActions, type ActionEnv } from "./actions";
import { Node, ScopeContext, TreeContext, type BlockView, type Tree, type TreeNode } from "./bind";
import { TreeScrollContext } from "./scroll";
import { stateKey, stateValue, treeStore } from "./store";

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export function TreeCard({
  data,
  ctx,
  blocks,
}: {
  data: BlocksData;
  ctx: RenderCtx<BlocksConfig>;
  blocks: Readonly<Record<string, BlockView>>;
}) {
  const { slug, componentId, config, col } = ctx;
  const qc = useQueryClient();
  const scroll = useContext(TreeScrollContext);
  const reduced = useReducedMotion();
  const store = treeStore(slug);
  const [startSheet, setStartSheet] = useState<number | null>(null);

  const pages = useRef(data.pages);
  useEffect(() => {
    pages.current = data.pages;
  }, [data.pages]);
  useEffect(() => {
    const { cards } = store;
    cards.set(config.key, {
      id: componentId,
      pageState: config.pages?.state,
      hasPage: (key) => !!pages.current?.[String(key)],
    });
    return () => void cards.delete(config.key);
  }, [store, config.key, config.pages?.state, componentId]);

  const tree = useMemo<Tree>(() => {
    const env: ActionEnv = {
      reduceMotion: reduced,
      get: (name) => stateValue(store.getState().values[stateKey(config, componentId, name)], config, name),
      set: (name, value) => store.getState().setValue(stateKey(config, componentId, name), value),
      fetchPage: (name, key) => {
        if (typeof key !== "string" && typeof key !== "number") return null;
        if (key === "current") return null;
        const card =
          config.pages?.state === name
            ? store.cards.get(config.key)
            : [...store.cards.values()].find((c) => c.pageState === name);
        if (!card || card.hasPage(key)) return null;
        return qc.ensureQueryData(blocksPageQuery(slug, card.id, key)).then(
          () => undefined,
          () => undefined,
        );
      },
      scrollTo: (component) => {
        const card = store.cards.get(component);
        if (card) scroll?.toCard(card.id);
      },
      // The one fixed sheet a card opens: the calendar's pill, moving a pay month's start.
      openSheet: (sheet, pm) => {
        if (sheet === "moveStart" && typeof pm === "number" && slug) setStartSheet(pm);
      },
      navigate: (to, table) =>
        router.navigate({
          pathname: "/apps/[slug]",
          params: { slug, view: to, ...(table ? { table } : null) },
        } as unknown as Href),
      toggleDone: (row, scope: BindScope) => {
        const field = config.doneField;
        if (typeof row !== "string" || !field) return;
        const item = scope.item as { data?: Record<string, unknown> } | undefined;
        const done = !item?.data?.[field];
        const patch = {
          [field]: done,
          ...(config.doneAtField ? { [config.doneAtField]: done ? doneAtNow() : null } : null),
        };
        void apiFetch(routes.record(row), {
          method: "PATCH",
          body: JSON.stringify({ data: patch, intent: "tick" }),
        }).finally(() => void qc.invalidateQueries({ queryKey: qk.app(slug) }));
      },
      wait,
    };
    return {
      slug,
      componentId,
      config,
      data,
      col,
      blocks,
      run: (tap, scope) => void runActions(tap, scope, env),
      showFoot: (grow) => scroll?.showFoot(componentId, grow),
    };
  }, [slug, componentId, config, data, col, blocks, qc, reduced, scroll, store]);

  const scope = useMemo<BindScope>(() => ({ now: data.now, read: data.reads }), [data.now, data.reads]);

  return (
    <TreeContext.Provider value={tree}>
      <ScopeContext.Provider value={scope}>
        <Node node={config.tree as unknown as TreeNode} />
        {startSheet !== null ? <StartSheet slug={slug} pm={startSheet} onClose={() => setStartSheet(null)} /> : null}
      </ScopeContext.Provider>
    </TreeContext.Provider>
  );
}
