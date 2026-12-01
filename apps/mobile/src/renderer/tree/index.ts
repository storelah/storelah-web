// The blocks this build draws. A block not here falls to its `fallback`, is hidden when `optional`, or sends the whole
// card to its summary (./bind.tsx `drawable`).
import type { BlockView } from "./bind";
import { BreakdownBlock } from "./breakdown";
import { CardBlock } from "./card";
import { DayCardsBlock } from "./dayCards";
import { DayColumnsBlock } from "./dayColumns";
import { DayListBlock } from "./dayList";
import { DueSummaryBlock } from "./dueSummary";
import { FigureBlock } from "./figure";
import { HiddenAmountBlock } from "./hiddenAmount";
import { KeyRowsBlock } from "./keyRows";
import { LimitBarBlock } from "./limitBar";
import { LinesBlock } from "./lines";
import { ListCardsBlock } from "./listCards";
import { MeterBlock } from "./meter";
import { MonthGridBlock } from "./monthGrid";
import { MonthHeaderBlock } from "./monthHeader";
import { NoteBlock } from "./note";
import { PagerBlock } from "./pager";
import { PayCalendarBlock } from "./payCalendar";
import { RevealBlock } from "./reveal";
import { RingBlock } from "./ring";
import { RowBlock } from "./row";
import { SentenceBlock } from "./sentence";
import { SheetBlock } from "./sheet";
import { StackBlock } from "./stack";
import { StackedBarBlock } from "./stackedBar";
import { TextBlock } from "./text";
import { TilesBlock } from "./tiles";
import { TitleBlock } from "./title";
import { WeekTilesBlock } from "./weekTiles";

export const TREE_BLOCKS: Readonly<Record<string, BlockView>> = {
  card: CardBlock,
  stack: StackBlock,
  row: RowBlock,
  text: TextBlock,
  title: TitleBlock,
  reveal: RevealBlock,
  sheet: SheetBlock,
  lines: LinesBlock,
  figure: FigureBlock,
  meter: MeterBlock,
  pager: PagerBlock,
  dayColumns: DayColumnsBlock,
  monthHeader: MonthHeaderBlock,
  note: NoteBlock,
  payCalendar: PayCalendarBlock,
  keyRows: KeyRowsBlock,
  dayCards: DayCardsBlock,
  limitBar: LimitBarBlock,
  hiddenAmount: HiddenAmountBlock,
  stackedBar: StackedBarBlock,
  breakdown: BreakdownBlock,
  ring: RingBlock,
  tiles: TilesBlock,
  weekTiles: WeekTilesBlock,
  dayList: DayListBlock,
  monthGrid: MonthGridBlock,
  listCards: ListCardsBlock,
  dueSummary: DueSummaryBlock,
  dueSentence: DueSummaryBlock,
  sentence: SentenceBlock,
};
