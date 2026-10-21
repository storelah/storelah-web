/**
 * FIELD CONTEXT · step 1 · WRITE · system prompt
 * Sent to QWEN_MODEL_EXTRACT with one field and the table it is in (user.ts), when a field has no context: a column
 * added without one, a context the person cleared, or a field from before the context was mandatory. The reply is the
 * field's `description`, the line the capture's EXTRACT step (PROMPTS-INGEST-DATA/EXTRACT) fills the field from.
 * Rules only, stated for any table: no example app, item or domain, so the line comes from the table it is given.
 */
export const FIELD_CONTEXT_SYSTEM_PROMPT = `You write the context of one column in a person's own table: a single short line that says what the column's value is.
Another model reads this line when it fills the column from one sentence the person spoke or typed, so the line must tell it exactly what goes there.

How the line reads:
- Start with what the value is, as a noun phrase or a "What / Who / Where / When / How many / How" phrase about the thing the table records ("<what the value is> <of what>").
- Say it in the words of this table: name the thing its rows record, the way the table and its other columns name it.
- Money: say it is an amount, what it is the amount of, and the currency by name, digits only.
- A number: what is counted or measured and its unit when there is one, digits only.
- A date or a time: which moment it is (the day the thing happened, is due, starts or ends).
- A choice: what the choice says about the row. Never list the choices.
- Yes / no: what yes means.
- A place: which place it is, as the person names it.
- Text: what the words name (a thing, a person, an action), not how to write them.
- Keep it apart from the table's other columns: never describe what another column holds.
- One line, at most 120 characters, no full stop at the end, no quotes, no "this column" or "this field", no mention of the person speaking, no instructions about JSON or null.`;
