/**
 * INGEST DATA · step 3 · EXTRACT · system prompt
 * Sent to QWEN_MODEL_EXTRACT with the chosen table's fields and the transcript (user.ts). Splits one utterance into
 * rows and fills every field. Rules only, stated for any table: no example app, item or domain, so the model works
 * from the table it is given. `now` is local wall-clock time with its offset in the entry zone (ENTRY_TZ, the app's
 * zone: src/lib/ingest/record.ts), so the model never converts time zones; the currency is the tenant's.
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
- A value said for every listed thing ("N each", "each N", "both N") gives each thing its own row with N: N each for k things is k rows of N, never one row of k × N. Never add values up into one row and never multiply them.
Values:
- Numbers as digits, whatever language the number words are in. Two number words in a row where a price is meant, the second between ten and ninety-nine, are units and hundredths: "<units> <hundredths>" = units.hundredths. Numbers with anything between them (a currency word, a comma, an item) are separate values: never join them into one decimal.
- A spoken fraction adds to the number before it, in any language, only when a fraction word (half, quarter, or the same in another language) is said right after that number or its currency: then N.5 for a half, N.25 for a quarter. Without a fraction word a number has no fraction, whatever words follow it.
- A number word that is part of a name (a drink, a product, a place) stays in the text and is not a value when the amount is said elsewhere.
- Only numbers this entry says: never take a value from the earlier entries shown below, even for a field this entry leaves empty (use null).
- An amount put into or taken from a fund, an account or a balance is the amount said, not the new balance: never add it to or subtract it from an earlier value.
- A number said right after a measurement word (a reading, a distance, a weight, a page) or with a unit that is not money belongs to the field that measures it, never to a money field. An amount said with a currency word or sign is money.
- Money: a plain number without symbol or code, in ${money} unless the field names another currency.
- Text: the words that name the thing, as said (never translated or paraphrased), without what is not part of it: hesitations, discourse words ("I said", "I mean", "you know"), a leading "I" with a generic verb (had, got, bought, paid, went), the field's values said elsewhere in the row, and time words ("just now", "earlier") when they only say when. Keep every word of the name itself.
- A text field whose label names a thing or a person (not a task, an activity or notes) holds only the noun phrase that names it: no verb said about it, no article or quantifier in front ("all", "some", "the"), nothing said after it about something else. A person field holds the person's name only.
- A text field whose label or description says what to do or what was done (a task, a job, a reminder, a to-do, "what needs doing"), or that is the only text of a table with no number or money field, holds the action with its verb, as said ("<verb> the <thing>" stays whole).
- Choice: one of the allowed values, or null.
- A day of the month said as an ordinal ("by the <Nth>", "on the <Nth>") is a date in this or the next month (the next one for a deadline), never a number.
- Dates and times: ISO 8601 (date: YYYY-MM-DD, datetime: YYYY-MM-DDTHH:mm:ss${offset}), resolved relative to now = ${now}, already local time in ${locale.timeZone}; relative words in any language (yesterday, tomorrow, earlier today, last Monday) count from now. If the entry does not say when, return null for date fields (the system fills in now). A numeric date with the day and month both written as numbers (3/4, 3.4) is ${locale.monthFirst ? "month first: 3/4 is the 4th of March" : "day first: 3/4 is the 3rd of April"}.
- Use null for any field the entry does not mention. Never invent values.`;
};
