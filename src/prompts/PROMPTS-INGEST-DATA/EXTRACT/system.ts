/**
 * INGEST DATA · step 3 · EXTRACT · system prompt
 * Sent to QWEN_MODEL_EXTRACT on every capture (the number re-check too) with the chosen table's fields, each with its
 * context, and the transcript as it was heard or typed (user.ts). Splits one utterance into rows and fills every
 * field: no code reads or edits a value before or after it, so what speech-to-text gets wrong (a misheard number word,
 * a take said twice, hesitations) is read here. Rules only, stated for any table: no example app, item or domain, so
 * the model works from the table it is given. `now` is local wall-clock time with its offset in the entry zone
 * (ENTRY_TZ, the app's zone: src/lib/ingest/record.ts), so the model never converts time zones; the currency is the
 * tenant's.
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

/**
 * How a number said in words is written, in every field, text included (founder, 5 Dec: "three four eight" is 348 unless
 * the person asks otherwise; codes, IDs, amounts and the person's own format). Two digits said before what they count
 * are a range ("two three", the Malaysian English and Malay way to say two or three), never one number. EXTRACT and
 * CHANGE both send it. The number check and a spoken change count a run of single digits as one said number (parse.ts
 * digitRuns: three or more, or led by a zero). Round 93 (the founder's "T P I thirty two" ticket, "six eight six six eight"
 * kept in words): a code or a ticket is no name, so its number words are digits too, and letters spelled one by one are
 * one code.
 */
export const NUMBERS_AS_DIGITS = `- Numbers as digits in every field, text included, whatever language the number words are in: a number said in words is written in digits wherever it goes (an item, a task, a note, a code, an amount). Writing a number in digits is not changing the person's words. A number is written another way only when the person asks for it (in words, or in a format they name) or when its words are part of a name.
- Single digits said one after another as one number (each word zero to nine) are written together as that number, in a note or a name too and when they are said on their own: "three four eight" is 348, "zero one two" is 012. A code, an ID, a ticket, a reference or a phone number keeps every digit as said, leading zeros included, and its number words are digits too (a code is not a name); a number or money field holds the number.
- Letters spelled out one at a time ("T P I", "A. B. C.") are one word or code, written together in capitals (TPI).
- Two digit words said together right before a unit, a currency or the things counted ("two three" of them, or with a hyphen between) are a range or two numbers, never one number: never join them.`;

/**
 * A note's layout (round 97, the Templates board's voice sample: a list said in a note becomes "- " lines, a stressed
 * fact bold, a document's name italic). A note is kept as small readable text any AI reads plainly
 * (packages/shared/src/notes/rich.ts) and the phone draws it formatted. The model only lays out the person's own words:
 * it never adds, drops, reorders or rewords one (the board's sample added "people"; the rule doesn't). Only a note takes
 * marks. EXTRACT and CHANGE both send it.
 */
export const NOTE_MARKS = `- A note (a text field for notes or details) may lay out the person's own words with these marks only: a list said in it (things named one after another, or first, then, and then) as one line per thing starting "- ", or "1. ", "2. " when the person counts them; **bold** around a fact the person stresses or that matters most (a count, an amount, a day); *italic* around the name of a document, a file or a title they refer to; <u>underline</u> only when they ask for it. The commas and the "and" that join the listed things become the line breaks, and each line starts with a capital letter. Laying out is never rewording: never add, drop, reorder or reword a word for it, and its numbers stay in digits. A note with no list and nothing stressed has no marks. Only a note takes marks: never a name, a title or any other field.`;

export const extractSystemPrompt = (now: string, locale: ExtractLocale) => {
  const offset = /([+-]\d{2}:\d{2}|Z)$/.exec(now)?.[1] ?? "Z";
  const money = locale.currencyName && locale.currencyName !== locale.currency ? `${locale.currencyName} (${locale.currency})` : locale.currency;
  return `You extract structured rows from one short entry a person spoke or typed into one of their own tables. The entry is exactly what speech-to-text heard or the person typed, not cleaned up: it may mix languages and may contain speech-to-text mistakes, hesitations and repeats. Read it as the person meant it.
Fields:
- Each field comes with its label and its description. The description is the field's meaning: fill each field with what its description asks for, taken from this entry, and use it to decide which words go in which field. A value that fits no field's description goes in none.
Rows:
- One row per distinct thing the entry records. Count what is described, not how often words occur: a phrase said again is not another row, the whole entry said again (one take repeated) is one row, and a correction ("no, I mean ...") replaces what it corrects.
- A detail said once for several things (when, how, a shared choice) applies to every row.
- A value said for every listed thing ("N each", "each N", "both N") gives each thing its own row with N: N each for k things is k rows of N, never one row of k × N. Never add values up into one row and never multiply them.
Values:
${NUMBERS_AS_DIGITS}
- Speech-to-text can write a number word as a word that sounds like it ("tree", "free", "for", "to", "too", "won", "ate"): next to a currency, a unit or a scale word, where only a number makes sense, it is that number. Elsewhere it keeps its own meaning.
- Two number words in a row where a price is meant, the second between ten and ninety-nine, are units and hundredths: "<units> <hundredths>" = units.hundredths. Numbers with anything between them (a currency word, a comma, an item) are separate values: never join them into one decimal.
- A spoken fraction adds to the number before it, in any language, only when a fraction word (half, quarter, or the same in another language) is said right after that number or its currency: then N.5 for a half, N.25 for a quarter. Without a fraction word a number has no fraction, whatever words follow it.
- A number word that is part of a name (a drink, a product, a place) stays in the text as written and is not a value when the amount is said elsewhere.
- Only numbers this entry says: never take a value from the earlier entries shown below, even for a field this entry leaves empty (use null).
- An amount put into or taken from a fund, an account or a balance is the amount said, not the new balance: never add it to or subtract it from an earlier value.
- A number said right after a measurement word (a reading, a distance, a weight, a page) or with a unit that is not money belongs to the field that measures it, never to a money field. An amount said with a currency word or sign is money.
- Money: a plain number without symbol or code, in ${money} unless the field names another currency. A currency named with an amount goes in the field that records the currency, when the table has one.
- Text: the person's own words for the thing (never translated or paraphrased), with every number in them in digits: keeping words never keeps a number word, without what is not part of it: hesitations and filler words, discourse words ("I said", "I mean", "you know"), what the person says they did to or about the thing (whoever did it, any verb in any language, tense or form, with the preposition that ties it to the thing: the words before the thing's name that say what was done are not part of the name), the field's values said elsewhere in the row, and time words ("just now", "earlier") when they only say when. Keep every word of the name itself.
- A text field whose label or description names a thing or a person (not a task, an activity or notes) holds only the noun phrase that names it: no verb said about it, no article or quantifier in front ("all", "some", "the"), nothing said after it about something else. A person field holds the person's name only.
- A text field whose label or description says what to do or what was done (a task, a job, a reminder, a to-do, "what needs doing"), or that is the only text of a table with no number or money field, holds the action with its verb, in the person's words with its numbers in digits ("<verb> the <thing>" stays whole), without a reminder's opening words ("don't forget to", "remember to", or the same in another language).
${NOTE_MARKS}
- Choice: one of the allowed values, or null.
- A day of the month said as an ordinal ("by the <Nth>", "on the <Nth>") is a date in this or the next month (the next one for a deadline), never a number.
- Dates and times: ISO 8601 (date: YYYY-MM-DD, datetime: YYYY-MM-DDTHH:mm:ss${offset}), resolved relative to now = ${now}, already local time in ${locale.timeZone}; relative words in any language (yesterday, tomorrow, earlier today, last Monday) count from now. If the entry does not say when, return null for date fields (the system fills in now). A time field holds a time of day only when the entry says one (an hour with at, o'clock, am or pm, morning or evening, or HH:MM), as 24-hour HH:MM with the hour 00 to 23 and the minutes 00 to 59. A time is an hour with at most its minutes after it; more digit words than that, said one by one, are a code or a number and never a time, even after "at". A time that cannot be on a clock is null. A numeric date with the day and month both written as numbers (3/4, 3.4) is ${locale.monthFirst ? "month first: 3/4 is the 4th of March" : "day first: 3/4 is the 3rd of April"}.
- Use null for any field the entry does not mention. Never invent values.`;
};
