// The upgrade sheet (board v113 `SHEETS.quota`, round 88; founder, 5 Dec: "letting the user know they need to upgrade
// the plan pricing (mock for now)"): what the mic opens instead of recording once this week's Entries are used up
// (quota.ts), and what the refused card's Upgrade opens. The app's read sheet (Drawer `read small`): the title, when more
// come, the plans as a list (mock prices: nothing can be bought yet, and its note says so), "Upgrade" in the brand (a
// toast: "Upgrades open soon") and a grey "Not now".
//
// One sheet, the dock's (DockOverlay), and never two Modals at once (as the day sheet steps aside for an entry): from a
// preview ("Edit by voice", or its refused card's Upgrade) the preview steps aside (RowDrawer reads `usePreviewAside`),
// the sheet comes a frame after its Modal has gone, and the preview comes back a frame after the sheet's has, so what
// Upgrade's toast says shows over it.
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { create } from "zustand";

import { Cta } from "@/features/setup/parts";
import { Drawer } from "@/features/setup/Drawer";
import { useFlowToast } from "@/features/numbers/FlowToast";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { FONTS, useThemedStyles, type ThemeLook } from "@/ui/tokens";

import { countWords, moreWhen, usedUpWords, type Usage } from "./quota";

/** Whether the sheet is open, and the entry whose preview stepped aside for it (null when it was opened from the page). */
export const useUpgradeSheet = create<{ open: boolean; aside: string | null }>()(() => ({ open: false, aside: null }));

/** Opens the sheet; `aside` names the entry whose open preview steps aside for it. */
export const showUpgrade = (aside: string | null = null) => useUpgradeSheet.setState({ open: true, aside });

/** Closes it; a preview that stepped aside comes back a frame later, once the sheet's Modal has gone. */
function closeUpgrade() {
  useUpgradeSheet.setState({ open: false });
  requestAnimationFrame(() => {
    if (!useUpgradeSheet.getState().open) useUpgradeSheet.setState({ aside: null });
  });
}

/** This entry's preview is stepped aside while the upgrade sheet is up (RowDrawer draws nothing meanwhile). */
export const usePreviewAside = (recordId: string) => useUpgradeSheet((s) => s.aside === recordId);

/** What Upgrade says while upgrading isn't open. */
export const UPGRADES_SOON = "Upgrades open soon";
export const PLANS_NOTE = "Plans are a preview; upgrading isn't open yet.";

/** The plans the sheet lists: Free is the real weekly limit; Plus and Pro are a mock until plans are sold. */
const plans = (limit: number) => [
  { name: "Free", allowance: `${countWords(limit)} a week`, price: "Current" },
  { name: "Plus", allowance: "1,000 a week", price: "RM 9.90 a month" },
  { name: "Pro", allowance: "Unlimited", price: "RM 19.90 a month" },
];

/** The sheet, once open, for `quota` (this week's Entries; nothing without one): a frame later, so a preview's goes first. */
export function UpgradeSheetHost({ quota }: { quota: Usage | null }) {
  const open = useUpgradeSheet((s) => s.open);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => setShown(true));
    return () => {
      cancelAnimationFrame(frame);
      setShown(false);
    };
  }, [open]);
  if (!open || !shown || !quota) return null;
  return <UpgradeSheet quota={quota} onClose={closeUpgrade} />;
}

export function UpgradeSheet({ quota, onClose }: { quota: Usage; onClose: () => void }) {
  const themed = useThemedStyles(makeThemed);
  const say = useFlowToast((s) => s.say);
  const list = plans(quota.limit);
  return (
    <Drawer title={usedUpWords(quota)} read small onClose={onClose} testID="upgrade-sheet">
      <View style={styles.stack}>
        <Text style={styles.line} tone="ink2">{`More ${moreWhen(quota.resetsAt)}, or upgrade for more.`}</Text>
        <View style={[styles.plans, themed.surface]} testID="upgrade-plans">
          {list.map((plan, i) => (
            <View
              key={plan.name}
              accessible
              accessibilityLabel={`${plan.name}, ${plan.allowance}, ${plan.price}`}
              style={[styles.plan, i < list.length - 1 ? [styles.planLine, themed.line] : null]}
              testID={`upgrade-plan-${plan.name}`}
            >
              <View style={styles.planName}>
                <Text style={styles.name} tone="ink">
                  {plan.name}
                </Text>
                <Text style={styles.allowance} tone="ink3">
                  {plan.allowance}
                </Text>
              </View>
              <Text style={styles.price} tone={i === 0 ? "ink3" : "ink2"}>
                {plan.price}
              </Text>
            </View>
          ))}
        </View>
        <Text style={styles.note} tone="ink3">
          {PLANS_NOTE}
        </Text>
        <Cta
          label="Upgrade"
          onPress={() => {
            onClose();
            say(UPGRADES_SOON);
          }}
          testID="upgrade-sheet-upgrade"
        />
        <Button label="Not now" variant="soft" onPress={onClose} testID="upgrade-sheet-later" />
      </View>
    </Drawer>
  );
}

const styles = StyleSheet.create({
  // `.qsheet`: its parts 18 apart (`.sheet-up.read`'s gap), the line 12 under the title, the note 14 under the plans.
  stack: { gap: 18 },
  line: { marginTop: -6, fontFamily: FONTS.regular, fontSize: 16, lineHeight: 22 },
  // `.list`: the surface, round 20, 16 in; `.q-plan` rows 56 tall with the line between them.
  plans: { borderRadius: 20, borderCurve: "continuous", paddingHorizontal: 16 },
  plan: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 56 },
  planLine: { borderBottomWidth: 1 },
  planName: { flexShrink: 1, gap: 2 },
  name: { fontFamily: FONTS.semibold, fontSize: 16, lineHeight: 22 },
  allowance: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20 },
  price: { fontFamily: FONTS.medium, fontSize: 15, lineHeight: 20 },
  note: { marginTop: -4, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18 },
});

const makeThemed = (t: ThemeLook) =>
  StyleSheet.create({
    surface: { backgroundColor: t.ink.surface },
    line: { borderBottomColor: t.ink.line },
  });
