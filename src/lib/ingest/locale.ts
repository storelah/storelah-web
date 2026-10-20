/**
 * The tenant's locale profile on the server: the currency a money field without its own reads in, the time zone of
 * "today" and "now", and the locale that names the currency and orders dates (schema.ts tenants.currency, time_zone,
 * locale). The capture route adopts the device's locale (x-locale, x-time-zone; packages/shared/src/capture/locale.ts)
 * as the tenant's the first time it sees one (`locale_set_at` still null); the pipeline reads the profile for every
 * capture, cached per process so it costs nothing on a warm one and overlaps the schema read on a cold one.
 *
 * Until a device has been seen the profile is the column defaults, except the time zone: CAPTURE_TIME_ZONE, when set,
 * stands in for a tenant that never told us its own.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, withTenant } from "@/lib/db/client";
import * as t from "@/lib/db/schema";
import { failureCode } from "./capture-log";
import { DEFAULT_LOCALE_PROFILE, LOCALE_HEADER, localeInZone, normalizeCurrency, normalizeLocale, normalizeTimeZone, profileFromDevice, TIME_ZONE_HEADER, type LocaleProfile } from "@storelah/shared/capture/locale";

export type TenantLocale = LocaleProfile & {
  /** True once a device (or the person) set the profile; false while it is the defaults. */
  seen: boolean;
};

const TTL_MS = 5 * 60_000;
type Entry = { value: TenantLocale; at: number };
const g = globalThis as unknown as { tenantLocales?: Map<string, Entry> };
const cache = (g.tenantLocales ??= new Map());

/** The time zone a tenant that never told us its own reads in: CAPTURE_TIME_ZONE, else the column default. */
function fallbackTimeZone(): string {
  return normalizeTimeZone(process.env.CAPTURE_TIME_ZONE) ?? DEFAULT_LOCALE_PROFILE.timeZone;
}

/**
 * A tenant row's profile, every value checked (a bad stored value falls back to the default). The locale takes the
 * region of the profile's time zone (localeInZone), so a profile adopted from an "en-US" browser in Kuala Lumpur before
 * the adoption did the same still reads numeric dates day first.
 */
export function profileOf(row: { currency: string; timeZone: string; locale: string; localeSetAt: Date | null } | undefined): TenantLocale {
  if (!row) return { ...DEFAULT_LOCALE_PROFILE, timeZone: fallbackTimeZone(), seen: false };
  const seen = row.localeSetAt !== null;
  const timeZone = (seen ? normalizeTimeZone(row.timeZone) : null) ?? fallbackTimeZone();
  const locale = normalizeLocale(row.locale) ?? DEFAULT_LOCALE_PROFILE.locale;
  return {
    currency: normalizeCurrency(row.currency) ?? DEFAULT_LOCALE_PROFILE.currency,
    timeZone,
    locale: seen ? localeInZone(locale, timeZone) : locale,
    seen,
  };
}

/** The tenant's profile: cached for five minutes per process; the defaults when it cannot be read. */
export async function tenantLocale(tenantId: string): Promise<TenantLocale> {
  const hit = cache.get(tenantId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  try {
    const [row] = await withTenant(tenantId, (tx) =>
      tx.select({ currency: t.tenants.currency, timeZone: t.tenants.timeZone, locale: t.tenants.locale, localeSetAt: t.tenants.localeSetAt }).from(t.tenants).where(eq(t.tenants.id, tenantId)).limit(1),
    );
    const value = profileOf(row);
    cache.set(tenantId, { value, at: Date.now() });
    return value;
  } catch (e) {
    console.warn(`[locale] tenant profile not read, using the defaults: ${failureCode(e)}`);
    return profileOf(undefined);
  }
}

/** Forgets a tenant's cached profile (tests, and after a write). */
export function invalidateTenantLocale(tenantId: string) {
  cache.delete(tenantId);
}

/**
 * Adopts the device's locale and time zone as the tenant's profile when the tenant has never had one (locale_set_at
 * null) and the device reported both, and its region names a currency: one guarded UPDATE by primary key on the owner connection (the tenant row has
 * no update policy for app_user; the tenant id comes from the session, as the capture route's every write). A tenant already set is a cache hit and no query.
 * Never throws: a capture is never refused over its locale.
 */
export async function adoptDeviceLocale(tenantId: string, device: { locale?: unknown; timeZone?: unknown }): Promise<void> {
  const profile = profileFromDevice(device);
  // Only a device that reported both is adopted: the lock (locale_set_at) would otherwise keep the default for the one
  // it left out (a locale without a time zone fixed "today" to the default zone for good). The next capture that
  // reports both sets it. The same for the currency: a device whose region names none ("en-001" in UTC) would lock the
  // default currency for good, so it is not adopted until one does.
  if (!profile.locale || !profile.timeZone || !profile.currency) return;
  if (cache.get(tenantId)?.value.seen) return;
  try {
    const [row] = await db
      .update(t.tenants)
      .set({ ...profile, localeSetAt: sql`now()` })
      .where(and(eq(t.tenants.id, tenantId), isNull(t.tenants.localeSetAt)))
      .returning({ currency: t.tenants.currency, timeZone: t.tenants.timeZone, locale: t.tenants.locale, localeSetAt: t.tenants.localeSetAt });
    if (row) {
      cache.set(tenantId, { value: profileOf(row), at: Date.now() });
      console.info(`[locale] tenant profile set from the device: ${row.locale}, ${row.timeZone}, ${row.currency}`);
    } else {
      // Already set (another process, or the person): read it fresh next time.
      const hit = cache.get(tenantId);
      if (!hit?.value.seen) cache.delete(tenantId);
    }
  } catch (e) {
    console.warn(`[locale] device profile not adopted: ${failureCode(e)}`);
  }
}

/** The device's locale from a capture request: the x-locale and x-time-zone headers, else body fields of those names. */
export function deviceLocaleOf(headers: Headers, body?: { locale?: unknown; timeZone?: unknown } | null): { locale?: unknown; timeZone?: unknown } {
  return { locale: headers.get(LOCALE_HEADER) ?? body?.locale, timeZone: headers.get(TIME_ZONE_HEADER) ?? body?.timeZone };
}
