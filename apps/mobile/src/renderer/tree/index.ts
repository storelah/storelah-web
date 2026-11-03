// The blocks this build draws. A block not here falls to its `fallback`, is hidden when `optional`, or sends the whole
// card to its summary (./bind.tsx `drawable`).
import type { BlockView } from "./bind";
import { CardBlock } from "./card";
import { DayColumnsBlock } from "./dayColumns";
import { FigureBlock } from "./figure";
import { LinesBlock } from "./lines";
import { MeterBlock } from "./meter";
import { PagerBlock } from "./pager";
import { RevealBlock } from "./reveal";
import { RowBlock } from "./row";
import { StackBlock } from "./stack";
import { TextBlock } from "./text";
import { TitleBlock } from "./title";

export const TREE_BLOCKS: Readonly<Record<string, BlockView>> = {
  card: CardBlock,
  stack: StackBlock,
  row: RowBlock,
  text: TextBlock,
  title: TitleBlock,
  reveal: RevealBlock,
  lines: LinesBlock,
  figure: FigureBlock,
  meter: MeterBlock,
  pager: PagerBlock,
  dayColumns: DayColumnsBlock,
};
