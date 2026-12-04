// The bar a template app's Data draws in place of the dock (TemplateData.tsx `DataBar`): how tall it stands, for what
// must clear it, a table's last rows and the undo ring (app/(tabs)/_layout.tsx). Apart from TemplateData so the tabs'
// layout reads it without loading Data.
import { useSafeAreaInsets } from "react-native-safe-area-context";

/** The bar's own height, without the phone's foot: its 52 pt "+" and 12 above it. */
const BAR = 12 + 52;

/** The bar's height with the phone's foot under it (34 at least). */
export function useDataBarHeight(): number {
  return BAR + Math.max(useSafeAreaInsets().bottom, 34);
}
