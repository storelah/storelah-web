/**
 * SHARED · JSON mode wrapper and the one repair round, used by every Qwen call in both flows
 * (src/lib/ai/qwen.ts generateValidatedJson). Model Studio's JSON mode needs the word "JSON" in the
 * prompt; the schema itself is enforced by Ajv after the reply.
 */

/** Appends the JSON Schema the reply must satisfy to the user message. */
export const withSchema = (prompt: string, schemaText: string) =>
  `${prompt}\n\nRespond with a single JSON object that conforms to this JSON Schema:\n${schemaText}`;

/** Second (and last) user turn after a reply failed validation: the errors, one per line. */
export const repairMessage = (errors: string[]) =>
  `That JSON was rejected:\n${errors.map((e) => `- ${e}`).join("\n")}\nReturn the corrected full JSON object only.`;
