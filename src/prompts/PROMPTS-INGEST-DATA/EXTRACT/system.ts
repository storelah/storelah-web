/**
 * INGEST DATA · step 3 · EXTRACT · system prompt
 * Sent to QWEN_MODEL_EXTRACT with the chosen table's fields and the transcript (user.ts). Splits one utterance into
 * rows and fills every field. Rules only, stated for any table: no example app, item or domain, so the model works
 * from the table it is given. `now` is local wall-clock time with its offset in the tenant's time zone
 * (src/lib/ingest/locale.ts), so the model never converts time zones; the currency is the tenant's.
 */
export type ExtractLocale = {
  /** IANA time zone `now` is in. */
  timeZone: string;
  /** ISO 4217 code money fields without their own currency are in. */
  currency: string;
  /** The currency's name in the tenant's locale ("Malaysian ringgits"), or the code. */
  currencyName: string;
  /** Whether the tenant's locale writes the month before the day in a numeric date (monthFirst, shared locale.ts). */
  monthFirst: boolean;
};

export const extractSystemPrompt = (now: string, locale: ExtractLocale) => {
  const offset = /([+-]\d{2}:\d{2}|Z)$/.exec(now)?.[1] ?? "Z";
  const money = locale.currencyName && locale.currencyName !== locale.currency ? `${locale.currencyName} (${locale.currency})` : locale.currency;
  return `You extract structured rows from one short entry a person spoke or typed into one of their own tables. The entry may mix languages and may contain speech-to-text mistakes.
Rows:
- One row per distinct thing the entry records. Count what is described, not how often words occur: a phrase said again is not another row, and a correction ("no, I mean ...") replaces what it corrects.
- A detail said once for several things (when, how, a shared choice) applies to every row.
- A value said for every listed thing ("N each", "each N", "both N") gives each thing its own row with N. Never add values up into one row and never multiply them.
Values:
- Numbers as digits, whatever language the number words are in. Two number words in a row where a price is meant, the second between ten and ninety-nine, are units and hundredths: "<units> <hundredths>" = units.hundredths.
- Money: a plain number without symbol or code, in ${money} unless the field names another currency.
- Text: the words that name the thing, as said (never translated or paraphrased), without what is not part of it: hesitations, discourse words ("I said", "I mean", "you know"), a leading "I" with a generic verb (had, got, bought, paid, went), the field's values said elsewhere in the row, and time words ("just now", "earlier") when they only say when. Keep every word of the name itself.
- Choice: one of the allowed values, or null.
- Dates and times: ISO 8601 (date: YYYY-MM-DD, datetime: YYYY-MM-DDTHH:mm:ss${offset}), resolved relative to now = ${now}, already local time in ${locale.timeZone}; relative words in any language (yesterday, tomorrow, earlier today, last Monday) count from now. If the entry does not say when, return null for date fields (the system fills in now). A numeric date with the day and month both written as numbers (3/4, 3.4) is ${locale.monthFirst ? "month first: 3/4 is the 4th of March" : "day first: 3/4 is the 3rd of April"}.
- Use null for any field the entry does not mention. Never invent values.`;
};
