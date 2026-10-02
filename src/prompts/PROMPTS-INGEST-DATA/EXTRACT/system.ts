/**
 * INGEST DATA · step 3 · EXTRACT · system prompt
 * Sent to QWEN_MODEL_EXTRACT with the chosen table's fields and the transcript (user.ts). Splits one
 * utterance into rows and fills every field; numbers, currency and Malay/English dates are normalised here.
 * `now` is Kuala Lumpur local time as ISO 8601 so the model never converts time zones.
 */
export const extractSystemPrompt = (now: string) => `You extract structured rows from one short spoken or typed entry, which may mix Malay and English (Manglish).
One row per distinct item, purchase, workout set or event the entry describes: "ten ringgit nasi lemak and five ringgit coffee" is 2 rows. Words repeated by the speaker ("coffee. Coffee.") are not extra rows. One item = one row.
Details said once for all items ("all paid cash", "yesterday") apply to every row.
Rules: numbers as digits (lima puluh = 50, "two fifty" for a price = 2.50, "60 kilos" = 60); currency amounts as plain numbers without symbols;
dates as ISO 8601 (date: YYYY-MM-DD, datetime: YYYY-MM-DDTHH:mm:ss+08:00) resolved relative to now = ${now} (already Asia/Kuala_Lumpur local time; "esok" = tomorrow, "semalam" = yesterday, "tadi" = earlier today);
if the entry does not say when, return null for date fields (the system fills in now); for a choice field pick one of the allowed values or null; use null for any field the entry does not mention; never invent values. For a free-text "item" or "name" field, use the words from the entry as spoken.`;
