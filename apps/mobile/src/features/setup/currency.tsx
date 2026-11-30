// Setup's currency (`poc.html` v88 round 64, `.setup .cur-row` and SHEETS.cur): a row under the salary that names it,
// "Currency … RM · Malaysian ringgit", opening the board's pick list. A pick closes the list, and the salary's prefix,
// its field's name and every amount setup writes after it follow. Only the words change: nothing is converted.
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { CURRENCIES, currencyLine, type CurrencyCode } from "@storelah/shared/money/currency";

import { useCurrency } from "@/lib/currency";
import { Icon } from "@/ui/Icon";
import { PressableScale } from "@/ui/Pressable";
import { Text } from "@/ui/Text";
import { COLORS, FONTS } from "@/ui/tokens";

import { Drawer } from "./Drawer";

/** The row and its sheet. `onPick` gets the code picked; the row reads the currency drawn here. */
export function CurrencyPicker({ onPick }: { onPick: (code: CurrencyCode) => void }) {
  const [open, setOpen] = useState(false);
  const c = useCurrency();
  return (
    <>
      <PressableScale
        onPress={() => setOpen(true)}
        feedback="opacity"
        accessibilityRole="button"
        accessibilityLabel={`Currency, ${c.symbol}, ${c.name}`}
        style={styles.row}
        testID="setup-currency-row"
      >
        <Text style={styles.label}>Currency</Text>
        <Text style={styles.shown} numberOfLines={1}>
          {currencyLine(c.code)}
        </Text>
        <Icon name="chevronRight" size={16} tone="ink3" />
      </PressableScale>
      {open ? (
        <CurrencySheet
          picked={c.code}
          onPick={(code) => {
            setOpen(false);
            onPick(code);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** The pick list: each currency's symbol and name, the one picked ticked. */
export function CurrencySheet({
  picked,
  onPick,
  onClose,
}: {
  picked: CurrencyCode;
  onPick: (code: CurrencyCode) => void;
  onClose: () => void;
}) {
  return (
    <Drawer title="Currency" small onClose={onClose} testID="currency-sheet">
      <View style={styles.picks} accessibilityRole="radiogroup" accessibilityLabel="Currency">
        {CURRENCIES.map((c, i) => {
          const on = c.code === picked;
          return (
            <PressableScale
              key={c.code}
              onPress={() => onPick(c.code)}
              feedback="opacity"
              accessibilityRole="radio"
              accessibilityLabel={`${c.symbol}, ${c.name}`}
              accessibilityState={{ checked: on }}
              style={[styles.pick, i === CURRENCIES.length - 1 ? null : styles.pickLine]}
              testID={`currency-${c.code}`}
            >
              <View style={styles.nameRow}>
                <Text style={[styles.name, styles.symbol]}>{c.symbol}</Text>
                <Text style={[styles.name, styles.shrink]} numberOfLines={1}>
                  {c.name}
                </Text>
              </View>
              {on ? (
                <View style={styles.tick}>
                  <Icon name="check" size={20} color={COLORS.brand} />
                </View>
              ) : null}
            </PressableScale>
          );
        })}
      </View>
    </Drawer>
  );
}

const styles = StyleSheet.create({
  // `.setup .cur-row`: the full width, 44 tall at least, 4 under the hint.
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "stretch",
    minHeight: 44,
    marginTop: 4,
    paddingHorizontal: 4,
  },
  label: { fontFamily: FONTS.regular, fontSize: 15, lineHeight: 20, color: COLORS.ink3 },
  shown: {
    flexShrink: 1,
    marginLeft: "auto",
    fontFamily: FONTS.semibold,
    fontSize: 15,
    lineHeight: 20,
    color: COLORS.ink,
  },
  // `.picks`, as "Money every month" draws them.
  picks: { borderRadius: 20, paddingHorizontal: 16, backgroundColor: COLORS.surface },
  pick: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, minHeight: 68 },
  pickLine: { borderBottomWidth: 1, borderBottomColor: COLORS.line },
  // `.cur-sheet .picks button`: 17/22; `.cur-n b`: the symbol in 600, at least 32 wide, 8 before the name.
  nameRow: { flexDirection: "row", alignItems: "baseline", gap: 8, flexShrink: 1 },
  name: { fontFamily: FONTS.regular, fontSize: 17, lineHeight: 22, color: COLORS.ink },
  symbol: { minWidth: 32, fontFamily: FONTS.semibold },
  shrink: { flexShrink: 1 },
  tick: { width: 24, height: 24, alignItems: "center", justifyContent: "center" },
});
