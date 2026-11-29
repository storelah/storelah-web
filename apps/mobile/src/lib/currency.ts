// The currency every amount on the phone is written in (`poc.html` v88 round 64): the app's own, picked at setup. An
// engine app's state says it; any other app's first amount field does; else Malaysian ringgit. What's drawn under a
// CurrencyContext (setup, a card, an app page) writes its amounts through useMoney, so only the prefix changes.
import { createContext, useCallback, useContext } from "react";

import { formatValue } from "@storelah/shared/blocks/bind";
import {
  currencyOf,
  DEFAULT_CURRENCY,
  isCurrencyCode,
  moneyText,
  type Currency,
  type CurrencyCode,
  type MoneyStyle,
} from "@storelah/shared/money/currency";

/** The currency code of what's drawn inside: ringgit unless an app or setup says another. */
export const CurrencyContext = createContext<CurrencyCode>(DEFAULT_CURRENCY);

/** The currency of what's drawn here. */
export const useCurrency = (): Currency => currencyOf(useContext(CurrencyContext));

/** Writers in the currency drawn here: a card format's (`rm`, `rm2`, `rmShort`) and an amount in a style. */
export function useMoney() {
  const code = useContext(CurrencyContext);
  const format = useCallback((value: unknown, f?: string) => formatValue(value, f, code), [code]);
  const amount = useCallback(
    (n: number, style: MoneyStyle = "whole") => moneyText(n, { currency: code, style }),
    [code],
  );
  return { code, currency: currencyOf(code), format, amount };
}

type FieldsLike = readonly { fields: readonly { type: string; options?: unknown }[] }[];

/** An app's currency: its engine's state's, else its first amount field's, else ringgit. */
export function currencyOfApp(
  state: { currency?: unknown } | null | undefined,
  collections?: FieldsLike | null,
): CurrencyCode {
  if (isCurrencyCode(state?.currency)) return state.currency;
  for (const c of collections ?? []) {
    for (const f of c.fields) {
      const code = f.type === "currency" ? (f.options as { currency?: unknown } | null)?.currency : undefined;
      if (isCurrencyCode(code)) return code;
    }
  }
  return DEFAULT_CURRENCY;
}
