/**
 * The device's locale profile on a capture: its language and region (BCP 47), its time zone (IANA) and the currency
 * its region uses (ISO 4217). Both clients already know the first two from Intl; they send them as two headers on
 * every POST /api/capture, and the server adopts them as the tenant's profile the first time it sees one (the tenant
 * starts on the defaults below). Pure, no platform APIs beyond Intl, so it runs in the browser, on Hermes and in Node.
 */

/** BCP 47 locale of the device ("en-MY", "en-US", "ms-MY"). */
export const LOCALE_HEADER = "x-locale";
/** IANA time zone of the device ("Asia/Kuala_Lumpur", "America/New_York"). */
export const TIME_ZONE_HEADER = "x-time-zone";

/** What a tenant reads as until a device has told the server otherwise (the product's first market). */
export const DEFAULT_LOCALE_PROFILE = { currency: "MYR", timeZone: "Asia/Kuala_Lumpur", locale: "en-MY" } as const;

export type LocaleProfile = { currency: string; timeZone: string; locale: string };

/** The device's locale and time zone from Intl; either is null where this engine cannot say. */
export function deviceLocale(): { locale: string | null; timeZone: string | null } {
  let locale: string | null = null;
  let timeZone: string | null = null;
  try {
    const o = new Intl.DateTimeFormat().resolvedOptions();
    locale = normalizeLocale(o.locale);
    timeZone = normalizeTimeZone(o.timeZone);
  } catch {
    // No Intl here: the server keeps the tenant's profile.
  }
  return { locale, timeZone };
}

/** The two headers for a capture upload; empty where the device cannot say. */
export function localeHeaders(
  device: { locale: string | null; timeZone: string | null } = deviceLocale(),
): Record<string, string> {
  const out: Record<string, string> = {};
  if (device.locale) out[LOCALE_HEADER] = device.locale;
  if (device.timeZone) out[TIME_ZONE_HEADER] = device.timeZone;
  return out;
}

/** A canonical BCP 47 tag ("en_my" → "en-MY"), or null for anything that is not one. */
export function normalizeLocale(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().replace(/_/g, "-");
  if (!s || s.length > 35 || !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(s)) return null;
  try {
    return Intl.getCanonicalLocales(s)[0] ?? null;
  } catch {
    return null;
  }
}

/** An IANA time zone this engine knows ("Asia/Kuala_Lumpur"), or null. */
export function normalizeTimeZone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s || s.length > 64 || !/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(s)) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: s }).resolvedOptions().timeZone ?? s;
  } catch {
    return null;
  }
}

/** An ISO 4217 code ("usd" → "USD"), or null. */
export function normalizeCurrency(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(s)) return null;
  try {
    new Intl.NumberFormat("en", { style: "currency", currency: s });
    return s;
  } catch {
    return null;
  }
}

/** The region of a locale ("en-MY" → "MY"; "ms" → "MY" where the engine can maximise it), or null. */
export function regionOf(locale: string): string | null {
  const explicit = /-([A-Z]{2}|\d{3})(?:-|$)/.exec(locale)?.[1];
  if (explicit) return explicit;
  try {
    const L = (Intl as unknown as { Locale?: new (tag: string) => { maximize(): { region?: string } } }).Locale;
    return L ? (new L(locale).maximize().region ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * The currency each region uses (ISO 3166-1 alpha-2 → ISO 4217). Intl has no API for this, so it is data: the
 * euro area first (Bulgaria since 1 January 2026), then every other region by code (Zimbabwe in ZiG, ZWG, since 2024).
 */
const EURO = "AD AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MC ME MT NL PT SI SK SM VA XK";
const REGION_CURRENCY =
  "AE:AED AF:AFN AG:XCD AL:ALL AM:AMD AO:AOA AR:ARS AU:AUD AW:AWG AZ:AZN BA:BAM BB:BBD BD:BDT BF:XOF BH:BHD BI:BIF " +
  "BJ:XOF BM:BMD BN:BND BO:BOB BR:BRL BS:BSD BT:BTN BW:BWP BY:BYN BZ:BZD CA:CAD CD:CDF CF:XAF CG:XAF CH:CHF CI:XOF CL:CLP " +
  "CM:XAF CN:CNY CO:COP CR:CRC CU:CUP CV:CVE CZ:CZK DJ:DJF DK:DKK DM:XCD DO:DOP DZ:DZD EC:USD EG:EGP ER:ERN ET:ETB FJ:FJD " +
  "GA:XAF GB:GBP GD:XCD GE:GEL GH:GHS GM:GMD GN:GNF GQ:XAF GT:GTQ GW:XOF GY:GYD HK:HKD HN:HNL HT:HTG HU:HUF ID:IDR IL:ILS " +
  "IN:INR IQ:IQD IR:IRR IS:ISK JM:JMD JO:JOD JP:JPY KE:KES KG:KGS KH:KHR KM:KMF KN:XCD KR:KRW KW:KWD KY:KYD KZ:KZT LA:LAK " +
  "LB:LBP LC:XCD LI:CHF LK:LKR LR:LRD LS:LSL LY:LYD MA:MAD MD:MDL MG:MGA MK:MKD ML:XOF MM:MMK MN:MNT MO:MOP MR:MRU MU:MUR " +
  "MV:MVR MW:MWK MX:MXN MY:MYR MZ:MZN NA:NAD NE:XOF NG:NGN NI:NIO NO:NOK NP:NPR NZ:NZD OM:OMR PA:PAB PE:PEN PG:PGK PH:PHP " +
  "PK:PKR PL:PLN PR:USD PY:PYG QA:QAR RO:RON RS:RSD RU:RUB RW:RWF SA:SAR SB:SBD SC:SCR SD:SDG SE:SEK SG:SGD SL:SLE SN:XOF " +
  "SO:SOS SR:SRD SS:SSP ST:STN SV:USD SY:SYP SZ:SZL TD:XAF TG:XOF TH:THB TJ:TJS TL:USD TM:TMT TN:TND TO:TOP TR:TRY TT:TTD " +
  "TW:TWD TZ:TZS UA:UAH UG:UGX US:USD UY:UYU UZ:UZS VC:XCD VE:VES VN:VND VU:VUV WS:WST YE:YER ZA:ZAR ZM:ZMW ZW:ZWG";

let regionMap: Map<string, string> | null = null;

/** The currency a region uses, or null when it is not known. */
export function currencyForRegion(region: string | null | undefined): string | null {
  if (!region) return null;
  if (!regionMap) {
    regionMap = new Map(REGION_CURRENCY.split(" ").map((p) => p.split(":") as [string, string]));
    for (const r of EURO.split(" ")) regionMap.set(r, "EUR");
  }
  return regionMap.get(region.toUpperCase()) ?? null;
}

/**
 * The region of the main IANA zones. A browser's language is often "en-US" wherever its owner lives, while the time
 * zone follows where the device is, so the zone's region decides the currency when it is known.
 */
const ZONE_REGION =
  "Asia/Kuala_Lumpur:MY Asia/Kuching:MY Asia/Singapore:SG Asia/Jakarta:ID Asia/Makassar:ID Asia/Jayapura:ID Asia/Pontianak:ID " +
  "Asia/Bangkok:TH Asia/Manila:PH Asia/Ho_Chi_Minh:VN Asia/Saigon:VN Asia/Phnom_Penh:KH Asia/Vientiane:LA Asia/Yangon:MM " +
  "Asia/Rangoon:MM Asia/Brunei:BN Asia/Dili:TL Asia/Hong_Kong:HK Asia/Macau:MO Asia/Taipei:TW Asia/Shanghai:CN Asia/Urumqi:CN " +
  "Asia/Tokyo:JP Asia/Seoul:KR Asia/Kolkata:IN Asia/Calcutta:IN Asia/Karachi:PK Asia/Dhaka:BD Asia/Colombo:LK Asia/Kathmandu:NP " +
  "Asia/Thimphu:BT Indian/Maldives:MV Asia/Dubai:AE Asia/Riyadh:SA Asia/Qatar:QA Asia/Bahrain:BH Asia/Kuwait:KW Asia/Muscat:OM " +
  "Asia/Jerusalem:IL Asia/Tel_Aviv:IL Asia/Amman:JO Asia/Beirut:LB Asia/Baghdad:IQ Asia/Tehran:IR Asia/Kabul:AF Asia/Tashkent:UZ " +
  "Asia/Almaty:KZ Asia/Bishkek:KG Asia/Dushanbe:TJ Asia/Ashgabat:TM Asia/Baku:AZ Asia/Tbilisi:GE Asia/Yerevan:AM " +
  "Asia/Ulaanbaatar:MN Europe/Istanbul:TR Europe/London:GB Europe/Dublin:IE Europe/Lisbon:PT Europe/Madrid:ES Europe/Paris:FR " +
  "Europe/Brussels:BE Europe/Amsterdam:NL Europe/Luxembourg:LU Europe/Berlin:DE Europe/Zurich:CH Europe/Vienna:AT Europe/Rome:IT " +
  "Europe/Malta:MT Europe/Prague:CZ Europe/Warsaw:PL Europe/Budapest:HU Europe/Bratislava:SK Europe/Ljubljana:SI Europe/Zagreb:HR " +
  "Europe/Belgrade:RS Europe/Sarajevo:BA Europe/Skopje:MK Europe/Tirane:AL Europe/Athens:GR Europe/Sofia:BG Europe/Bucharest:RO " +
  "Europe/Chisinau:MD Europe/Kiev:UA Europe/Kyiv:UA Europe/Minsk:BY Europe/Moscow:RU Europe/Vilnius:LT Europe/Riga:LV " +
  "Europe/Tallinn:EE Europe/Helsinki:FI Europe/Stockholm:SE Europe/Oslo:NO Europe/Copenhagen:DK Atlantic/Reykjavik:IS " +
  "Asia/Nicosia:CY Europe/Monaco:MC America/New_York:US America/Chicago:US America/Denver:US America/Phoenix:US " +
  "America/Los_Angeles:US America/Anchorage:US Pacific/Honolulu:US America/Detroit:US America/Indiana/Indianapolis:US " +
  "America/Puerto_Rico:PR America/Toronto:CA America/Vancouver:CA America/Edmonton:CA America/Winnipeg:CA America/Halifax:CA " +
  "America/St_Johns:CA America/Regina:CA America/Mexico_City:MX America/Tijuana:MX America/Monterrey:MX America/Cancun:MX " +
  "America/Guatemala:GT America/El_Salvador:SV America/Tegucigalpa:HN America/Managua:NI America/Costa_Rica:CR " +
  "America/Panama:PA America/Havana:CU America/Jamaica:JM America/Santo_Domingo:DO America/Port-au-Prince:HT " +
  "America/Bogota:CO America/Caracas:VE America/Lima:PE America/Guayaquil:EC America/La_Paz:BO America/Santiago:CL " +
  "America/Argentina/Buenos_Aires:AR America/Buenos_Aires:AR America/Montevideo:UY America/Asuncion:PY America/Sao_Paulo:BR " +
  "America/Manaus:BR America/Fortaleza:BR America/Recife:BR Australia/Sydney:AU Australia/Melbourne:AU Australia/Brisbane:AU " +
  "Australia/Perth:AU Australia/Adelaide:AU Australia/Darwin:AU Australia/Hobart:AU Pacific/Auckland:NZ Pacific/Fiji:FJ " +
  "Pacific/Port_Moresby:PG Africa/Cairo:EG Africa/Lagos:NG Africa/Accra:GH Africa/Nairobi:KE Africa/Addis_Ababa:ET " +
  "Africa/Dar_es_Salaam:TZ Africa/Kampala:UG Africa/Kigali:RW Africa/Johannesburg:ZA Africa/Casablanca:MA Africa/Algiers:DZ " +
  "Africa/Tunis:TN Africa/Tripoli:LY Africa/Khartoum:SD Africa/Dakar:SN Africa/Abidjan:CI Africa/Douala:CM Africa/Kinshasa:CD " +
  "Africa/Luanda:AO Africa/Lusaka:ZM Africa/Harare:ZW Africa/Maputo:MZ Africa/Windhoek:NA Africa/Gaborone:BW " +
  "Indian/Mauritius:MU Indian/Antananarivo:MG";

let zoneMap: Map<string, string> | null = null;

/** The region a time zone lies in, or null when it is not one of the main zones (UTC, Etc/*, small islands). */
export function regionOfTimeZone(timeZone: string | null | undefined): string | null {
  if (!timeZone) return null;
  zoneMap ??= new Map(ZONE_REGION.split(" ").map((p) => p.split(":") as [string, string]));
  return zoneMap.get(timeZone) ?? null;
}

type LocaleCtor = new (tag: string, options?: { region?: string }) => { toString(): string };

/**
 * The locale with the region its time zone lies in ("en-US" in Asia/Kuala_Lumpur → "en-MY"; "zh-Hant-TW" in
 * Asia/Hong_Kong → "zh-Hant-HK"). A browser's language is often "en-US" wherever its owner lives, while the time zone
 * follows where the device is, and the locale orders numeric dates and names the currency, so the zone's region wins
 * when it is known, as it does for the currency. Unchanged when the zone's region is unknown or already the locale's.
 */
export function localeInZone(locale: string, timeZone: string | null | undefined): string {
  const zone = regionOfTimeZone(timeZone);
  if (!zone || regionOf(locale) === zone) return locale;
  try {
    const L = (Intl as unknown as { Locale?: LocaleCtor }).Locale;
    if (L) return normalizeLocale(new L(locale, { region: zone }).toString()) ?? locale;
  } catch {
    // An engine without Intl.Locale options: the language with the zone's region below.
  }
  const language = /^[A-Za-z]{2,3}/.exec(locale)?.[0];
  return (language && normalizeLocale(`${language}-${zone}`)) || locale;
}

const dateOrders = new Map<string, boolean>();

/**
 * Whether `locale` writes the month before the day in a numeric date (en-US and ja-JP: 3/4 is March 4th; en-GB and
 * en-MY: the 3rd of April). Day first when unknown or when this engine cannot say.
 */
export function monthFirst(locale: string | null | undefined): boolean {
  if (!locale) return false;
  let v = dateOrders.get(locale);
  if (v === undefined) {
    try {
      const parts = new Intl.DateTimeFormat(locale, {
        year: "numeric",
        month: "numeric",
        day: "numeric",
        timeZone: "UTC",
      }).formatToParts(new Date(Date.UTC(2001, 10, 22)));
      const month = parts.findIndex((x) => x.type === "month");
      const day = parts.findIndex((x) => x.type === "day");
      v = month >= 0 && day >= 0 && month < day;
    } catch {
      v = false;
    }
    dateOrders.set(locale, v);
  }
  return v;
}

/**
 * The profile a device's locale and time zone imply: its locale with the region of its time zone (localeInZone), its
 * time zone, and the currency of the region its time zone lies in (else its locale's region). A part the device did
 * not give (or gave invalid) is left out.
 */
export function profileFromDevice(raw: { locale?: unknown; timeZone?: unknown }): Partial<LocaleProfile> {
  const out: Partial<LocaleProfile> = {};
  const locale = normalizeLocale(raw.locale);
  const timeZone = normalizeTimeZone(raw.timeZone);
  if (locale) out.locale = localeInZone(locale, timeZone);
  if (timeZone) out.timeZone = timeZone;
  const currency =
    currencyForRegion(regionOfTimeZone(timeZone)) ?? (locale ? currencyForRegion(regionOf(locale)) : null);
  if (currency) out.currency = currency;
  return out;
}
