// `sheet`: its children in a bottom sheet while its state is true (`poc.html` SHEETS.why, SHEETS.pm): the reasoning
// behind a figure, a pay month's figures. Its ✕ and the scrim close it. Under a pager, only the page on show opens it.
import { createContext, useContext } from "react";

import { plainText } from "@storelah/shared/blocks/bind";

import { Drawer } from "@/features/setup/Drawer";

import { Kids, useBound, useStateValue, type BlockProps } from "./bind";
import { PageShownContext } from "./pager";

/** A block drawn in a sheet: lines read as a sheet's paragraphs, not a card's inset box. */
export const InSheetContext = createContext(false);

export function SheetBlock({ node }: BlockProps) {
  const scope = useBound(node);
  const [open, setOpen] = useStateValue(node.state as string);
  const shown = useContext(PageShownContext);
  if (!open || !shown) return null;
  return (
    <Drawer
      title={plainText(String(node.text ?? ""), scope)}
      sub={node.sub ? plainText(String(node.sub), scope) : undefined}
      read
      onClose={() => setOpen(false)}
      testID={node.id}
    >
      <InSheetContext.Provider value>
        <Kids kids={node.kids} />
      </InSheetContext.Provider>
    </Drawer>
  );
}
