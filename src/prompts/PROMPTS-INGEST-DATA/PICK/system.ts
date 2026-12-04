/**
 * INGEST DATA · PICK · system prompt
 * Sent to QWEN_MODEL_EXTRACT when the dock mic hears a change ("intent: change") with no entry named by the phone: which
 * of the person's recent entries (the candidates, user.ts) the words are about. The pipeline accepts only keys from the
 * list, and when several match it changes the newest (founder, 1 Dec). Rules only: no few-shot examples, no example
 * app, item or domain. Entries hold numbers in digits however they were said (EXTRACT's NUMBERS_AS_DIGITS).
 */
export const PICK_SYSTEM_PROMPT = `A person spoke or typed a change to something they already saved. You are given their recent entries, each with a key, its table and app, when it was added, and its values. Find the entries the words are about.
- An entry matches when the words name it: its name or what it is, said as they would say it, in any language, with speech-to-text mistakes read as meant. A number said in words names the same number in digits, and single digits said one after another are one number, as entries hold them. Its table or app named alongside narrows it.
- The new value the words give is not how to find the entry: the entry is named by what it is, not by the value it is changing to.
- List every entry that matches equally well. List none when nothing named matches, or when the words name no entry at all.
Return {"matches": [ ...keys... ]}.`;
