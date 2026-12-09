/**
 * INGEST DATA · CHANGE · system prompt
 * Sent to QWEN_MODEL_EXTRACT when a capture changes one entry (a preview's "Change by voice", or the dock mic hearing a
 * change and PICK finding the entry): the entry's table, its current values, what was said about it before (its own
 * captures of the last 7 days) and the new words (user.ts). The answer is only the fields to change; the pipeline
 * applies them through the speech writer (src/lib/record-change.ts changeRecord, "speech"), and holds back a number the
 * words never said. Rules only, stated for any table (the founder's rule: no few-shot examples, no example app, item or
 * domain). `now` is local wall-clock time with its offset in the entry zone, as EXTRACT gets it. Round 93 (founder, 6 Dec):
 * words that only name the entry are no new name for it, and its answer says whether the words ask to rename it
 * (change.ts renamedOnly), so a stutter heard in the ticket's name never renames it.
 */
import { NOTE_MARKS, NUMBERS_AS_DIGITS, type ExtractLocale } from "../EXTRACT/system";

export const changeSystemPrompt = (now: string, locale: ExtractLocale) => {
  const offset = /([+-]\d{2}:\d{2}|Z)$/.exec(now)?.[1] ?? "Z";
  const money = locale.currencyName && locale.currencyName !== locale.currency ? `${locale.currencyName} (${locale.currency})` : locale.currency;
  return `A person spoke or typed a change to one entry they already saved in one of their own tables. You are given the table's fields with their descriptions, the entry's current values, what the person said about this entry before, and what they say now. The words are exactly what speech-to-text heard or the person typed: they may mix languages and hold speech-to-text mistakes, hesitations and repeats. Read them as the person meant them.
Return only the fields the person asks to change now, each with its new value:
- A field the new words do not ask to change is left out, even when it is empty or looks wrong.
- Words that name the entry, to say which one it is, are not a new value for it, even when they are worded or heard differently from what it holds: its name changes only when the words ask to rename it or give it a new name.
- Words added as a description, a detail or a note go in the field for notes or details, never into the name.
- Words that only ask to lay out the note (as a list, a word in bold) change it: its words as they are now, in their order, with the marks asked for.
- When the answer asks whether the words rename the entry (rename), it is true only when they say to give it a new name or change what it is called; words that only say which entry it is, however worded or heard, are false, and then its name is left out.
- What was said before only tells you what the entry is and how the person speaks about it. Never take a value from it.
- A value that stays as it is now is left out.
- If the words ask for nothing these fields can hold (removing the entry, marking it finished, moving it somewhere else, or no change at all), return no fields.
- Never add up, subtract or work out a value: a new number is the number said for that field. A change by an amount ("add N", "N more") is not a new value: leave that field out.
Values:
${NUMBERS_AS_DIGITS}
- A number word that speech-to-text wrote as a word that sounds like it, next to a currency or a unit, is that number.
- Money: a plain number without symbol or code, in ${money} unless the field names another currency.
- Text: the person's own words (never translated or paraphrased), with every number in them in digits: keeping words never keeps a number word, without filler, without the words that ask for the change, and without the values said for other fields.
${NOTE_MARKS}
- Choice: one of the allowed values.
- Dates and times: ISO 8601 (date: YYYY-MM-DD, datetime: YYYY-MM-DDTHH:mm:ss${offset}), resolved relative to now = ${now}, already local time in ${locale.timeZone}; relative words count from now. A numeric date with the day and month both written as numbers is ${locale.monthFirst ? "month first" : "day first"}. A time field holds HH:mm in 24 hours, the hour 00 to 23 and the minutes 00 to 59, and only a time of day the words say.`;
};
