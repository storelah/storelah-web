// A whole `blocks` card: its tree, with what its blocks need around them. A tap runs here, because it can reach other
// cards: their page state, their place on the page.
import { useQueryClient } from "@tanstack/react-query";
import { router, type Href } from "expo-router";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "react-native-reanimated";

import { routes } from "@storelah/shared/api/routes";
import type { BindScope } from "@storelah/shared/blocks/bind";
import type { BlockReadResult, BlocksData } from "@storelah/shared/records/component-data";
import { doneAtNow } from "@storelah/shared/records/mark-done";
import type { BlocksConfig } from "@storelah/shared/registry/types/blocks";

import { StartSheet } from "@/features/numbers/StartSheet";
import { EntryDrawer } from "@/features/record/RowDrawer";
import { apiFetch } from "@/lib/api/client";
import { blocksPageQuery } from "@/lib/api/queries/data";
import { qk } from "@/lib/api/queries/keys";

import { useGlance } from "../glance";
import type { RenderCtx } from "../views/view";
import { runActions, type ActionEnv } from "./actions";
import { Node, ScopeContext, TreeContext, type BlockView, type Tree, type TreeNode } from "./bind";
import { TreeScrollContext } from "./scroll";
import { declOf, stateKey, stateValue, treeStore, type CardRef } from "./store";

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** The table of an entry a card drew: the days read whose days hold it. */
export function rowTable(config: BlocksConfig, read: BindScope["read"], id: string): string | null {
  const reads = (config.reads ?? {}) as Record<string, { table?: string }>;
  const results = (read ?? {}) as Record<string, BlockReadResult | undefined>;
  for (const [name, spec] of Object.entries(reads)) {
    const got = results[name];
    if (got?.kind === "days" && got.days.some((d) => d.rows.some((r) => r.id === id)))
      return spec.table ?? config.collection;
  }
  return null;
}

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
  // A card's own state belongs to where it's drawn: a sheet opened on the app page doesn't open on Home beneath it.
  const owner = useGlance() ? `home:${componentId}` : componentId;
  const store = treeStore(slug);
  const [startSheet, setStartSheet] = useState<number | null>(null);
  const [entry, setEntry] = useState<{ table: string; id: string } | null>(null);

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
      get: (name) => stateValue(store.getState().values[stateKey(config, owner, name)], config, name),
      set: (name, value) => store.getState().setValue(stateKey(config, owner, name), value),
      fetchPage: (name, key) => {
        if (typeof key !== "string" && typeof key !== "number") return null;
        if (key === "current") return null;
        // A shared state pages every card that reads it (one pay month moves four), so each gets its page first.
        const cards = declOf(config, name)?.shared ? [...store.cards.values()] : [store.cards.get(config.key)];
        const missing = cards.filter((c): c is CardRef => !!c && c.pageState === name && !c.hasPage(key));
        if (missing.length === 0) return null;
        return Promise.all(
          missing.map((c) => qc.ensureQueryData(blocksPageQuery(slug, c.id, key)).catch(() => undefined)),
        ).then(() => undefined);
      },
      scrollTo: (component) => {
        const card = store.cards.get(component);
        if (card) scroll?.toCard(card.id);
      },
      // The one fixed sheet a card opens: the pay month's dates, moving its start.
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
      openRow: (row, scope: BindScope) => {
        const table = typeof row === "string" && slug ? rowTable(config, scope.read, row) : null;
        if (table) setEntry({ table, id: row as string });
      },
      wait,
    };
    return {
      slug,
      componentId,
      owner,
      config,
      data,
      col,
      blocks,
      run: (tap, scope) => void runActions(tap, scope, env),
      showFoot: (grow) => scroll?.showFoot(componentId, grow),
    };
  }, [slug, componentId, owner, config, data, col, blocks, qc, reduced, scroll, store]);

  const scope = useMemo<BindScope>(() => ({ now: data.now, read: data.reads }), [data.now, data.reads]);

  return (
    <TreeContext.Provider value={tree}>
      <ScopeContext.Provider value={scope}>
        <Node node={config.tree as unknown as TreeNode} />
        {startSheet !== null ? <StartSheet slug={slug} pm={startSheet} onClose={() => setStartSheet(null)} /> : null}
        {entry ? <EntryDrawer slug={slug} {...entry} onClose={() => setEntry(null)} /> : null}
      </ScopeContext.Provider>
    </TreeContext.Provider>
  );
}
