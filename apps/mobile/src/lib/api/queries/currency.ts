// An app's currency from what's already read (round 64): kept apart from @/lib/currency, so what only writes amounts
// never pulls in the API client.
import { useQuery } from "@tanstack/react-query";

import type { CurrencyCode } from "@storelah/shared/money/currency";

import { currencyOfApp } from "@/lib/currency";

import { appBundleQuery } from "./apps";
import { moneyFactsQuery } from "./money";

/**
 * An app's currency from what's already read: its facts (only read here, never fetched: the screens that need them
 * fetch them) and its bundle's fields. Ringgit until either is here.
 */
export function useAppCurrency(slug: string): CurrencyCode {
  const facts = useQuery({ ...moneyFactsQuery(slug, false) }).data;
  const bundle = useQuery({ ...appBundleQuery(slug), enabled: false }).data;
  return currencyOfApp(facts?.state, bundle?.collections);
}
