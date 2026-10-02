/**
 * BUILD APP · step 1 · DESIGN · user message
 * The person's own words, quoted. The JSON Schema of the expected blueprint is appended by the
 * shared JSON wrapper (PROMPTS-SHARED/JSON-REPAIR) and the reply is validated and linted before use.
 */
export const designUserPrompt = (request: string) => `Design an app for this request:\n"""${request}"""`;
