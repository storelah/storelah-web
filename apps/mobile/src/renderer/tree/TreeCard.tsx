// A whole `blocks` card: its tree, with what its blocks need around them. A tap runs here, because it can reach other
// cards: their page state, their place on the page. A tick shows at once wherever the entry is drawn, then the undo
// ring offers to take "Done" back (`poc.html` td-tick, round 88); opening it again says nothing. An entry a list draws opens in its drawer, as its preview
// first where its table has one (`poc.html` v70 td-edit, row-open).
import { useQueryClient } from "@tanstack/react-query";
import { router, type Href } from "expo-router";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "react-native-reanimated";

import type { BindScope } from "@storelah/shared/blocks/bind";
import type { BlockReadResult, BlockRow, BlocksData } from "@storelah/shared/records/component-data";
import { isYes } from "@storelah/shared/records/filters";
import { doneAtNow } from "@storelah/shared/records/mark-done";
import type { BlocksConfig } from "@storelah/shared/registry/types/blocks";

import { useFlowToast } from "@/features/numbers/FlowToast";
import { StartSheet } from "@/features/numbers/StartSheet";
import { EntryDrawer } from "@/features/record/RowDrawer";
import { failureText } from "@/lib/api/client";
import { useAppBundle } from "@/lib/api/queries/apps";
import { blocksPageQuery } from "@/lib/api/queries/data";
import { useUpdateRecord } from "@/lib/api/queries/records";
import { useAppCurrency } from "@/lib/api/queries/currency";
import { CurrencyContext } from "@/lib/currency";
import { haptic } from "@/ui/haptics";
import { useUndo } from "@/ui/UndoRing";

import { useGlance } from "../glance";
import type { RenderCtx } from "../views/view";
import { runActions, type ActionEnv } from "./actions";
import { Node, ScopeContext, TreeContext, type BlockView, type Tree, type TreeNode } from "./bind";
import { TreeScrollContext } from "./scroll";
import { keptDone } from "./sets";
import { declOf, homeOwner, stateKey, stateValue, treeStore, type CardRef } from "./store";

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** The table of an entry a card drew: the days read whose days hold it, or the rows read (a summary's set) that does. */
export function rowTable(config: BlocksConfig, read: BindScope["read"], id: string): string | null {
  const reads = (config.reads ?? {}) as Record<string, { table?: string }>;
  const results = (read ?? {}) as Record<string, BlockReadResult | undefined>;
  for (const [name, spec] of Object.entries(reads)) {
    const got = results[name];
    const holds =
      got?.kind === "days"
        ? got.days.some((d) => d.rows.some((r) => r.id === id))
        : got?.kind === "rows" && got.rows.some((r) => r.id === id);
    if (holds) return spec.table ?? config.collection;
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
  const { slug, componentId, config, col, today } = ctx;
  const qc = useQueryClient();
  const { mutateAsync: change } = useUpdateRecord();
  const say = useFlowToast((s) => s.say);
  const offerUndo = useUndo((s) => s.offerUndo);
  const withdraw = useUndo((s) => s.withdraw);
  const { data: bundle } = useAppBundle(slug);
  const collections = bundle?.collections;
  const scroll = useContext(TreeScrollContext);
  const reduced = useReducedMotion();
  // A card's own state belongs to where it's drawn: a sheet opened on the app page doesn't open on Home beneath it.
  const owner = useGlance() ? homeOwner(componentId) : componentId;
  const store = treeStore(slug);
  const [startSheet, setStartSheet] = useState<number | null>(null);
  const [entry, setEntry] = useState<{ table: string; id: string } | null>(null);
  const [adding, setAdding] = useState<{ table: string; preset: Readonly<Record<string, string>> } | null>(null);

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
        const table = typeof row === "string" ? rowTable(config, scope.read, row) : null;
        const collectionId = (collections ?? [col]).find((c) => c.key === table)?.id;
        if (typeof row !== "string" || !field || !collectionId) return;
        const done = !isYes((scope.item as BlockRow | undefined)?.data[field]);
        // A row a set keeps shows each write at once too, the ring's Undo among them.
        const write = (to: boolean) => {
          keptDone(store, owner, row, field, to);
          return change({
            id: row,
            collectionId,
            intent: "tick",
            data: {
              [field]: to,
              ...(config.doneAtField ? { [config.doneAtField]: to ? doneAtNow() : null } : null),
            },
          }).catch((e: unknown) => {
            keptDone(store, owner, row, field, !to);
            throw e;
          });
        };
        const refused = (e: unknown) => {
          haptic.error();
          say(failureText(e));
        };
        haptic.selection();
        if (!done) {
          write(false).catch(refused);
          return;
        }
        // A tick refused has nothing to take back: its ring goes as it says why.
        const undo = () => void write(false).catch(refused);
        write(true).catch((e: unknown) => {
          withdraw(undo);
          refused(e);
        });
        offerUndo("Done", undo);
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
      today,
      blocks,
      run: (tap, scope) => void runActions(tap, scope, env),
      showFoot: (grow) => scroll?.showFoot(componentId, grow),
      rowOpen: entry !== null || adding !== null,
      addRow: (table, preset) => {
        if (slug) setAdding({ table, preset });
      },
    };
  }, [
    slug,
    componentId,
    owner,
    config,
    data,
    col,
    today,
    blocks,
    qc,
    reduced,
    scroll,
    store,
    change,
    say,
    offerUndo,
    withdraw,
    collections,
    entry,
    adding,
  ]);

  // Its figures in the app's currency (round 64), the card's words and its blocks' own amounts alike.
  const currency = useAppCurrency(slug);
  const scope = useMemo<BindScope>(
    () => ({ now: data.now, read: data.reads, currency }),
    [data.now, data.reads, currency],
  );

  return (
    <TreeContext.Provider value={tree}>
      <CurrencyContext.Provider value={currency}>
        <ScopeContext.Provider value={scope}>
          <Node node={config.tree as unknown as TreeNode} />
          {startSheet !== null ? <StartSheet slug={slug} pm={startSheet} onClose={() => setStartSheet(null)} /> : null}
          {entry && bundle ? (
            <EntryDrawer
              bundle={bundle}
              table={entry.table}
              target={{ kind: "row", id: entry.id }}
              onClose={() => setEntry(null)}
              // A tick on its preview reaches a row the set shown keeps, as a tick on the card does.
              onDone={(id, done) => config.doneField && keptDone(store, owner, id, config.doneField, done)}
            />
          ) : null}
          {adding && bundle ? (
            <EntryDrawer
              bundle={bundle}
              table={adding.table}
              target={{ kind: "add", preset: adding.preset }}
              onClose={() => setAdding(null)}
            />
          ) : null}
        </ScopeContext.Provider>
      </CurrencyContext.Provider>
    </TreeContext.Provider>
  );
}
