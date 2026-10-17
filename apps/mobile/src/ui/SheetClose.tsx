// A sheet's close button: the small round grey "x" at the top right of every formSheet (the held sheet, an entry's
// detail, the Notifications entry). 30pt drawn, 44pt to touch (PressableScale grows the hit area).
import { StyleSheet } from "react-native";

import { Icon } from "./Icon";
import { PressableScale } from "./Pressable";
import { COLORS } from "./tokens";

const SIZE = 30;

export function SheetClose({
  onPress,
  testID,
  accessibilityHint,
}: {
  onPress: () => void;
  testID: string;
  /** What closing leaves behind, when that is not obvious ("Leaves it waiting in Notifications"). */
  accessibilityHint?: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Close"
      accessibilityHint={accessibilityHint}
      testID={testID}
      style={styles.close}
    >
      <Icon name="close" size={14} tone="ink2" strokeWidth={2} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  close: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.surface,
  },
});
