// A component's own menu on the Overview (web ComponentMenu.tsx), opened by holding its tile: its title and kind, then
// "Move Earlier" and "Move Later" (the way to reorder without dragging) and "Delete", which takes it off the page
// after an alert (its table and entries are kept). It floats in the screen's layer where the finger held (over the
// finger when the bottom of the screen is too near), over a clear backdrop that closes it on a touch anywhere else.
// SortableBento owns what the actions do.
import { FloatingMenu } from "@/ui/Menu";
import { SPACE } from "@/ui/tokens";

export type ComponentMenuProps = {
  id: string;
  title: string;
  /** What kind of component it is ("Chart", "Streak"). */
  kind: string;
  /** Where the finger held, in window coordinates. */
  at: { x: number; y: number };
  canMoveEarlier: boolean;
  canMoveLater: boolean;
  onMove: (by: -1 | 1) => void;
  onDelete: () => void;
  onClose: () => void;
};

export function ComponentMenu({
  id,
  title,
  kind,
  at,
  canMoveEarlier,
  canMoveLater,
  onMove,
  onDelete,
  onClose,
}: ComponentMenuProps) {
  return (
    <FloatingMenu
      anchor={{ x: at.x, y: at.y, width: 0, height: 0 }}
      gap={SPACE.md}
      onClose={onClose}
      backdropTestID="component-menu-backdrop"
      label={`${title} options`}
      title={title}
      subtitle={kind}
      testID={`component-menu-${id}`}
      items={[
        {
          label: "Move Earlier",
          icon: "moveEarlier",
          onPress: () => onMove(-1),
          disabled: !canMoveEarlier,
          testID: "component-menu-earlier",
        },
        {
          label: "Move Later",
          icon: "moveLater",
          onPress: () => onMove(1),
          disabled: !canMoveLater,
          testID: "component-menu-later",
        },
        { label: "Delete", icon: "delete", destructive: true, onPress: onDelete, testID: "component-menu-delete" },
      ]}
    />
  );
}
