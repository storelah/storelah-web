/**
 * blocks: a card drawn from a tree of catalogue blocks (../../blocks/catalogue.ts), with its reads, the engine values it
 * picks, its own state and an optional pager (docs/architecture/template-foundation.md section 2). `collection` is the
 * primary table, so the bundle, the Problem text and the data route treat it like any other card.
 *
 * The flat schema below can't reach into the tree, the reads or the state, so the module's `check` walks them
 * (checkTree). What they point at is checked against the app's tables and engine by checkBlocks, at seed, adoption
 * and any edit. Only templates make these cards: the app builder never picks one.
 */
import { Type, type Static } from "@sinclair/typebox";
import { Pages, Summary } from "../../blocks/catalogue";
import { blocksFieldKeys, checkTree } from "../../blocks/check";
import { defineComponent, Key } from "../module";

const Name = Type.String({ minLength: 1, maxLength: 40, pattern: "^[A-Za-z][A-Za-z0-9_]*$" });
const Open = Type.Object({}, { additionalProperties: true });

export const BlocksV1 = Type.Object(
  {
    /** The card's name on the page: what `scrollTo` and `config.home.order` find it by. */
    key: Name,
    collection: Key,
    home: Type.Optional(Type.Object({ order: Type.Integer({ minimum: 1, maximum: 20 }) }, { additionalProperties: false })),
    /** What an older build draws for the whole card, and what web draws. Required. */
    summary: Summary,
    /** Engine groups by the name the tree reads them by: `now` once, `page` per page. */
    values: Type.Optional(Type.Object({ now: Type.Optional(Type.String({ maxLength: 40 })), page: Type.Optional(Type.String({ maxLength: 40 })) }, { additionalProperties: false })),
    /** Named reads (catalogue `Read`), walked by checkTree. */
    reads: Type.Optional(Open),
    /** Named state (catalogue `StateDecl`), walked by checkTree. */
    state: Type.Optional(Open),
    pages: Type.Optional(Pages),
    /** For `toggleDone`: the boolean field it flips, and the field that keeps when. */
    doneField: Type.Optional(Key),
    doneAtField: Type.Optional(Key),
    tree: Type.Object({ b: Type.String({ minLength: 1, maxLength: 40 }) }, { additionalProperties: true }),
  },
  { additionalProperties: false },
);
export type BlocksConfig = Static<typeof BlocksV1>;

export const blocks = defineComponent({
  type: "blocks",
  schema: BlocksV1,
  label: "Card",
  builder: false,
  check: (cfg) => checkTree(cfg),
  lint: () => [],
  fieldKeys: (cfg) => blocksFieldKeys(cfg),
});
