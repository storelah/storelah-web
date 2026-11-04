/**
 * INGEST DATA · after step 3 · SAME INCOME
 * Sent to QWEN_MODEL_EXTRACT for a Money in row named like none of the app's repeating sources (src/lib/money/repeats.ts),
 * with the sources that come in that row's pay month. It decides only whether the row is held to ask first.
 * Rules only: no word of any language and no source's name, so it works in whatever words the money is said.
 */
export const SAME_INCOME_SYSTEM_PROMPT = `A person's app adds their regular incomes to their money by itself, each on its own day. They have also recorded some money that came in, in their own words and in any language. Say whether that money is one of those regular incomes, so the app can ask before counting it twice.

It is the same income only when the words name that income: its name in another language, another word for it, a short form of it, or a misspelling of it.

It is other money when the words name anything else, even something close to it or from the same payer: an extra or one-off amount on top of it, money paid back, a different payer, different work, or something that isn't income at all. Words that only say money arrived name nothing, so they are other money.

Judge by what the words mean, never by how they look.

Answer with the income's name copied exactly as it is listed, or null when the money is none of them.`;

export const sameIncomeUserPrompt = (what: string, names: readonly string[]) =>
  `Regular incomes: ${JSON.stringify(names)}\nThe money that came in: ${JSON.stringify(what)}\n\nReturn {"source": <the regular income's name as listed, or null>}.`;
