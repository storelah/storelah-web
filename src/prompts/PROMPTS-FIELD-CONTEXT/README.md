# PROMPTS-FIELD-CONTEXT

Flow: a column with no context gets one. The context (`fields.description`) is the one line that says what a column's value is ("Day the bill is due"); the capture's EXTRACT step (`../PROMPTS-INGEST-DATA/EXTRACT`) reads it to fill the column from a spoken sentence, so it is mandatory (`drizzle/0007_fields_description_nonempty.sql`). Code: `src/lib/ai/field-context.ts`. No root run of its own: the call is logged (usage step `field-context`) under the flow that asked for it, the capture's ingest flow or a column added or edited by hand.

| Step | Folder | Model | What is sent |
| --- | --- | --- | --- |
| 1 WRITE | `WRITE/system.ts`, `WRITE/user.ts` | Qwen (`QWEN_MODEL_EXTRACT`), JSON mode, thinking off, temperature 0.2 | the rules for one line (what the value is, its unit or currency, no example app or domain); the app's name and description, the table's name and description, the column's name, type, choices, unit and currency (its own, else the tenant's), and the table's other columns by name and type |
| 2 VALIDATE | (code, `cleanContext`) | none | Ajv against `{ description: 1-200 characters }`; the line kept is the first, without quotes or a closing full stop |
| 3 REPAIR | `../PROMPTS-SHARED/JSON-REPAIR` | same model | the errors, once |
| 4 SAVE | (code, `addField`, `updateFieldContext`, `ensureFieldContexts`) | none | the line is stored as the column's context; when the model fails, the column's label is stored instead (`ensureFieldContexts` keeps the blank and tries again on the next call) |

When it runs: a column added without a context (`addField`), a context saved empty (`PATCH /api/collections/[id]/fields/[fieldId]`, `updateFieldContext`), and every blank context of a table from before the context was mandatory (`ensureFieldContexts`, called when a capture is routed to the table). A context the person wrote is never rewritten.
